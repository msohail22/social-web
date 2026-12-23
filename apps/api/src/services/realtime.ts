import type { Bindings } from "../types/bindings";

export type PostEvent = {
  type: "post.created" | "post.liked" | "post.unliked" | "comment.created";
  postId: string;
  occurredAt: string;
  data?: { likeCount?: number; commentCount?: number };
};

export type ConversationEvent = {
  type: "message.created";
  conversationId: string;
  occurredAt: string;
  data: { messageId: string };
};

const publish = async (
  env: Pick<Bindings, "POST_ROOMS">,
  roomId: string,
  event: PostEvent | ConversationEvent,
): Promise<void> => {
  if (!env.POST_ROOMS) return;
  try {
    const id = env.POST_ROOMS.idFromName(roomId);
    await env.POST_ROOMS.get(id).fetch("https://post-room.internal/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(event),
    });
  } catch (error) {
    console.error(JSON.stringify({
      level: "error",
      event: "realtime.publish_failed",
      roomId,
      message: error instanceof Error ? error.message : "Unknown error",
    }));
  }
};

export const publishPostEvent = (env: Pick<Bindings, "POST_ROOMS">, event: PostEvent) =>
  publish(env, event.postId, event);

export const publishConversationEvent = (env: Pick<Bindings, "POST_ROOMS">, event: ConversationEvent) =>
  publish(env, event.conversationId, event);
