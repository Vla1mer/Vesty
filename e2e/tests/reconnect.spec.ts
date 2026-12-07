import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type WebSocketRoute,
} from "@playwright/test";

const API_URL = process.env.API_URL ?? "http://localhost:8080";
const PASSWORD = "Passw0rd1";
const OUTAGE_MS = 60_000;
const NAME_ID_CLAIM = "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier";

interface Account {
  userName: string;
  userId: number;
  headers: { Authorization: string };
}

async function createAccount(request: APIRequestContext, userName: string): Promise<Account> {
  const data = { userName, password: PASSWORD };
  expect((await request.post(`${API_URL}/api/User/register`, { data })).ok()).toBeTruthy();
  const login = await request.post(`${API_URL}/api/User/login`, { data });
  expect(login.ok()).toBeTruthy();

  const { accessToken } = await login.json();
  const claims = JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString());
  return {
    userName,
    userId: Number(claims[NAME_ID_CLAIM]),
    headers: { Authorization: `Bearer ${accessToken}` },
  };
}

async function controlNetwork(page: Page) {
  let online = true;
  const sockets: WebSocketRoute[] = [];

  await page.route(`${API_URL}/**`, (route) =>
    online ? route.continue() : route.abort("internetdisconnected")
  );
  await page.routeWebSocket(/\/chatHub/, async (socket) => {
    if (online) sockets.push(socket, socket.connectToServer());
    else await socket.close();
  });

  return {
    async cut() {
      online = false;
      await Promise.all(sockets.splice(0).map((socket) => socket.close()));
    },
    restore() {
      online = true;
    },
  };
}

test("messages sent during a one minute outage appear after the connection returns", async ({
  page,
  request,
}) => {
  const stamp = Date.now().toString(36);
  const reader = await createAccount(request, `reader_${stamp}`);
  const writer = await createAccount(request, `writer_${stamp}`);
  const created = await request.post(`${API_URL}/api/Chat/direct/${reader.userId}`, {
    headers: writer.headers,
  });
  expect(created.ok()).toBeTruthy();
  const chat = await created.json();

  const send = async (content: string) => {
    const response = await request.post(`${API_URL}/api/Message/${chat.id}/messages`, {
      headers: writer.headers,
      data: { content },
    });
    expect(response.ok()).toBeTruthy();
  };
  const shown = (content: string) =>
    page.getByRole("main").getByRole("paragraph").filter({ hasText: content });

  const network = await controlNetwork(page);
  await page.goto("/login");
  await page.locator("input[name=userName]").fill(reader.userName);
  await page.locator("input[name=password]").fill(PASSWORD);
  await page.locator("button[type=submit]").click();
  await page.waitForURL("**/chats");

  const connected = page.waitForEvent("console", (m) => m.text() === "[SignalR] Connected");
  await page.goto(`/chats/${chat.id}`);
  await connected;

  await send(`before ${stamp}`);
  await expect(shown(`before ${stamp}`)).toBeVisible();

  await network.cut();
  await send(`missed first ${stamp}`);
  await send(`missed second ${stamp}`);
  await page.waitForTimeout(OUTAGE_MS);
  await expect(shown(`missed first ${stamp}`)).toHaveCount(0);

  network.restore();
  await expect(shown(`missed first ${stamp}`)).toBeVisible({ timeout: 45_000 });
  await expect(shown(`missed second ${stamp}`)).toBeVisible();

  await send(`after ${stamp}`);
  await expect(shown(`after ${stamp}`)).toBeVisible();
});
