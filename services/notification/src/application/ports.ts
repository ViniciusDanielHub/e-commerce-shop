import type { Message } from "../domain/messages.ts";

export type Mailer = (message: Message) => Promise<void>;
