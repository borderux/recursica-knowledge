// The chat tool for the cluster's alerts and buttons. Every alert goes through post():
//
//   post(channel, kind, text, ref)   kind is "info" (no buttons), "alert" (no buttons, marked red)
//                                    or a button set from actions.mjs
//
// Slack is the chat tool today (CHAT=slack, the default). Another chat tool, such as Microsoft
// Teams, plugs in as a second implementation of post(), plus a bot like bot.mjs that turns the
// tool's button clicks into the same actions.
import { buttonBlocks, clusterTz } from "./actions.mjs";
import { slackApi } from "./bot.mjs";
import { senderFields } from "../kit/slack.mjs";

// An alert's mark: the red bar Slack draws beside a message's attachment.
export const ALERT_COLOR = "#d40000";

// The message's own fields for a kind with no buttons: an alert carries its text in a red attachment too,
// and the message's text stays, for notifications and for readers that don't show attachments.
export const plainFields = (kind, text) => (kind === "alert" ? { attachments: [{ color: ALERT_COLOR, text, fallback: text }] } : {});

// allowed() lists the channels this computer may post to: the cluster channel and each local
// stack's own channel. A post to any other channel is refused, so one client's alert can never
// land in another client's channel.
//
// Every post logs its result through log() (stderr by default, so post.mjs's stdout stays the
// message's timestamp): "slack: posted info to the cluster's channel (ts …)". A post Slack refuses
// is logged by slackApi as "slack chat.postMessage: <error>"; one that gets no answer is logged here,
// and resolves to { ok: false, error } instead of throwing.
export function makeChannel(env = process.env, allowed = () => [env.SLACK_CHANNEL_ID], log = (line) => console.error(line)) {
  const chat = env.CHAT ?? "slack";
  if (chat === "slack") {
    const api = slackApi(env.SLACK_BOT_TOKEN);
    return {
      post: async (channel, kind, text, ref, blocks) => {
        const to = channel ?? env.SLACK_CHANNEL_ID;
        if (!(await allowed()).includes(to)) { console.error(`refused a post to channel ${to}: not this computer's channel`); return { ok: false }; }
        // The message shows this computer's name, and the computer's icon, as the sender.
        const where = to === env.SLACK_CHANNEL_ID ? "the cluster's channel" : "a stack's channel";
        try {
          const j = await api("chat.postMessage", { channel: to, text, ...senderFields(env.COMPUTER, env.SLACK_ICON),
          ...(blocks ? { blocks } : kind === "info" || kind === "alert" ? plainFields(kind, text) : { blocks: buttonBlocks(kind, text, env.COMPUTER, ref, clusterTz(env)) }) });
          if (j?.ok) log(`slack: posted ${kind} to ${where} (ts ${j.ts})`);
          return j;
        } catch (e) {
          log(`slack: the post (${kind}) to ${where} failed: no answer from Slack: ${e.message}`);
          return { ok: false, error: `no answer from Slack: ${e.message}` };
        }
      },
    };
  }
  throw new Error(`CHAT=${chat} is not supported yet. Slack is the chat tool today.`);
}
