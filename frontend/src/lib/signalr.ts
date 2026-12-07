import {
  HubConnection,
  HubConnectionBuilder,
  HubConnectionState,
  LogLevel,
} from "@microsoft/signalr";
import { getFreshAccessToken } from "../api/client";
import type {
  ChatDto,
  ChatDeletedSignalrDto,
  ChatRenamedSignalrDto,
  MessageDto,
  MessageDeletedSignalrDto,
  MessageReactionsSignalrDto,
  MessagePinnedSignalrDto,
  UserTypingSignalrDto,
  FriendDto,
  UserPresenceDto,
} from "../types/api";

const API_URL = import.meta.env.VITE_API_URL ?? "https://localhost:7033";
const HUB_URL = `${API_URL}/chatHub`;
const RECONNECT_DELAYS_MS = [0, 2000, 10000, 30000];

type Handler<T> = (payload: T) => void;

interface HubEvent<T> {
  name: string;
  handlers: Set<Handler<T>>;
}

function createEvent<T>(name: string): HubEvent<T> {
  return { name, handlers: new Set() };
}

const messageReceived = createEvent<MessageDto>("MessageReceived");
const messageUpdated = createEvent<MessageDto>("MessageUpdated");
const messageReactionsUpdated = createEvent<MessageReactionsSignalrDto>(
  "MessageReactionsUpdated"
);
const messagePinned = createEvent<MessagePinnedSignalrDto>("MessagePinned");
const messageDeleted = createEvent<MessageDeletedSignalrDto>("MessageDeleted");
const chatCreated = createEvent<ChatDto>("ChatCreated");
const chatDeleted = createEvent<ChatDeletedSignalrDto>("ChatDeleted");
const chatRenamed = createEvent<ChatRenamedSignalrDto>("ChatRenamed");
const chatUpdated = createEvent<{ chatId: number }>("ChatUpdated");
const userTyping = createEvent<UserTypingSignalrDto>("UserTyping");
const friendRequestReceived = createEvent<FriendDto>("FriendRequestReceived");
const friendshipAccepted = createEvent<FriendDto>("FriendshipAccepted");
const friendshipRemoved = createEvent<number>("FriendshipRemoved");
const presenceChanged = createEvent<UserPresenceDto>("PresenceChanged");
const reconnected = createEvent<void>("reconnected");

function subscribe<T>(event: HubEvent<T>) {
  return (handler: Handler<T>): (() => void) => {
    event.handlers.add(handler);
    return () => {
      event.handlers.delete(handler);
    };
  };
}

export const onMessageReceived = subscribe(messageReceived);
export const onMessageUpdated = subscribe(messageUpdated);
export const onMessageReactionsUpdated = subscribe(messageReactionsUpdated);
export const onMessagePinned = subscribe(messagePinned);
export const onMessageDeleted = subscribe(messageDeleted);
export const onChatCreated = subscribe(chatCreated);
export const onChatDeleted = subscribe(chatDeleted);
export const onChatRenamed = subscribe(chatRenamed);
export const onChatUpdated = subscribe(chatUpdated);
export const onUserTyping = subscribe(userTyping);
export const onFriendRequestReceived = subscribe(friendRequestReceived);
export const onFriendshipAccepted = subscribe(friendshipAccepted);
export const onFriendshipRemoved = subscribe(friendshipRemoved);
export const onPresenceChanged = subscribe(presenceChanged);
export const onReconnected = subscribe(reconnected);

let connection: HubConnection | null = null;

function attach<T>(conn: HubConnection, event: HubEvent<T>): void {
  conn.on(event.name, (payload: T) => {
    event.handlers.forEach((handler) => handler(payload));
  });
}

function buildConnection(): HubConnection {
  const conn = new HubConnectionBuilder()
    .withUrl(HUB_URL, {
      accessTokenFactory: () => getFreshAccessToken(),
    })
    .withAutomaticReconnect({
      nextRetryDelayInMilliseconds: ({ previousRetryCount }) =>
        RECONNECT_DELAYS_MS[Math.min(previousRetryCount, RECONNECT_DELAYS_MS.length - 1)],
    })
    .configureLogging(LogLevel.Warning)
    .build();

  attach(conn, messageReceived);
  attach(conn, messageUpdated);
  attach(conn, messageDeleted);
  attach(conn, messageReactionsUpdated);
  attach(conn, messagePinned);
  attach(conn, chatCreated);
  attach(conn, chatDeleted);
  attach(conn, chatRenamed);
  attach(conn, chatUpdated);
  attach(conn, userTyping);
  attach(conn, presenceChanged);
  attach(conn, friendRequestReceived);
  attach(conn, friendshipAccepted);
  attach(conn, friendshipRemoved);

  conn.onreconnected(() => {
    console.log("[SignalR] Reconnected");
    reconnected.handlers.forEach((handler) => handler());
  });

  return conn;
}

export async function startConnection(): Promise<void> {
  if (connection && connection.state !== HubConnectionState.Disconnected) {
    return;
  }

  connection = buildConnection();

  try {
    await connection.start();
    console.log("[SignalR] Connected");
  } catch (err) {
    console.error("[SignalR] Connection failed:", err);
    connection = null;
    throw err;
  }
}

export async function stopConnection(): Promise<void> {
  if (!connection) return;

  try {
    await connection.stop();
    console.log("[SignalR] Disconnected");
  } finally {
    connection = null;
  }
}

export function getConnection(): HubConnection | null {
  return connection;
}

export function isConnected(): boolean {
  return connection?.state === HubConnectionState.Connected;
}

export function sendTyping(chatId: number): void {
  if (connection?.state !== HubConnectionState.Connected) return;
  connection.invoke("Typing", chatId).catch(() => {});
}
