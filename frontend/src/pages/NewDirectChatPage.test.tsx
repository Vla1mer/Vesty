import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
vi.mock("../lib/signalr", async () => (await import("../test/signalrMock")).signalrMock);
vi.mock("../api/attachments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/attachments")>()),
  uploadAttachment: vi.fn(async () => ({ id: 77 })),
}));

import { NewDirectChatPage } from "./NewDirectChatPage";
import { uploadAttachment } from "../api/attachments";
import { renderWithProviders, signIn } from "../test/renderWithProviders";
import { installServer, requests, resetServer, stubJson } from "../test/server";

const posted = () => requests.filter((r) => r.method.toLowerCase() === "post").map((r) => r.url);

function renderPage() {
  return renderWithProviders(<NewDirectChatPage />, {
    route: "/chats/new/2",
    path: "/chats/new/:userId",
  });
}

describe("NewDirectChatPage", () => {
  beforeEach(() => {
    resetServer();
    installServer();
    signIn(1, "vlad");
    vi.mocked(uploadAttachment).mockClear();
    stubJson("get", "/api/User/2", { id: 2, userName: "petya" });
  });

  it("creates the chat only when the picked file is sent", async () => {
    stubJson("post", "/api/Chat/direct/2", { id: 9 });
    stubJson("post", "/api/Message/9/messages", { id: 1, chatId: 9 });
    const { container } = renderPage();
    await screen.findByPlaceholderText("Type a message...");

    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    await userEvent.upload(container.querySelector<HTMLInputElement>("input[type=file]")!, file);

    expect(screen.getByText("notes.txt")).toBeInTheDocument();
    expect(posted()).toEqual([]);
    expect(uploadAttachment).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() =>
      expect(posted()).toEqual(["/api/Chat/direct/2", "/api/Message/9/messages"])
    );
    expect(vi.mocked(uploadAttachment).mock.calls[0].slice(0, 2)).toEqual([9, file]);
    expect(requests.find((r) => r.url === "/api/Message/9/messages")?.data).toMatchObject({
      attachmentIds: [77],
    });
  });

  it("sends plain text in a single request", async () => {
    stubJson("post", "/api/Message/direct", { id: 1, chatId: 9 });
    renderPage();

    await userEvent.type(await screen.findByPlaceholderText("Type a message..."), "hi");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => expect(posted()).toEqual(["/api/Message/direct"]));
  });
});
