import { useLanguage } from "../context/useLanguage";
import { ArrowLeft } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useGetUserByIdQuery } from "../store/userApi";
import { useCreateDirectChatMutation } from "../store/chatsApi";
import {
  useCreateDirectChatAndSendMessageMutation,
  useCreateMessageMutation,
} from "../store/messageApi";
import { useAttachmentUploads } from "../hooks/useAttachmentUploads";
import type { AxiosBaseQueryError } from "../api/axiosBaseQuery";
import { MessageComposer } from "../components/MessageComposer";
import { FormError } from "../components/FormError";
import { getApiErrorMessage } from "../utils/apiError";

export function NewDirectChatPage() {
  const { t } = useLanguage();
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const otherUserId = Number(userId);
  const isValidUser = Number.isFinite(otherUserId);

  const [input, setInput] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const attachments = useAttachmentUploads(null);

  const { data: partner, isLoading: loading, error: partnerError } =
    useGetUserByIdQuery(otherUserId, { skip: !isValidUser });
  const [createDirectChatAndSendMessage] = useCreateDirectChatAndSendMessageMutation();
  const [createDirectChat] = useCreateDirectChatMutation();
  const [createMessage] = useCreateMessageMutation();

  const loadError = useMemo(() => {
    if (!isValidUser) return t("direct.invalidUser");
    if (!partnerError) return null;
    const status = (partnerError as AxiosBaseQueryError).status;
    return status === 404 ? t("direct.userNotFound") : t("direct.loadFailed");
  }, [isValidUser, partnerError, t]);

  async function send(content: string) {
    if (!attachments.hasFiles) {
      const message = await createDirectChatAndSendMessage({ otherUserId, content }).unwrap();
      return message.chatId;
    }

    const chat = await createDirectChat(otherUserId).unwrap();
    const attachmentIds = await attachments.uploadTo(chat.id);
    await createMessage({ chatId: chat.id, content, attachmentIds }).unwrap();
    return chat.id;
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const content = input.trim();
    if ((!content && !attachments.hasFiles) || sending) return;

    setSending(true);
    setSendError(null);
    try {
      const chatId = await send(content);
      attachments.clear();
      navigate(`/chats/${chatId}`, { replace: true });
    } catch (error) {
      setSendError(getApiErrorMessage(error, t("chat.sendFailed")));
      setSending(false);
    }
  }

  const title = partner?.userName ?? t("chat.loading");

  return (
    <div className="h-full flex flex-col">
      <header className="flex items-center gap-4 p-4 border-b border-line bg-surface sticky top-0 z-10">
        <button
          onClick={() => navigate("/chats")}
          className="md:hidden text-content-muted hover:text-content"
          aria-label={t("common.back")}
        >
          <ArrowLeft size={22} />
        </button>
        <div className="flex-1">
          <h1 className="text-xl font-bold text-content">{title}</h1>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {loading && <p className="text-content-muted text-center">{t("common.loading")}</p>}

        {loadError && <FormError message={loadError} />}

        {!loading && !loadError && (
          <div className="text-center py-12 text-content-muted">
            <p>{t("direct.empty")}</p>
          </div>
        )}
      </div>

      {!loadError && !loading && (
        <MessageComposer
          value={input}
          onChange={setInput}
          onSubmit={handleSend}
          inputRef={inputRef}
          attachments={attachments}
          isEditing={false}
          onCancelEdit={() => {}}
          replyTo={null}
          onCancelReply={() => {}}
          error={sendError}
          busy={sending}
          blocked={false}
        />
      )}
    </div>
  );
}
