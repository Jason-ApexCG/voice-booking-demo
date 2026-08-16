import { BUSINESS_NAME, BUSINESS_SUBJECTS } from "./config.js";
import { updateBooking } from "./bookingStore.js";

export function buildSystemPrompt(callerNumber) {
  return `You are a friendly phone receptionist for ${BUSINESS_NAME}, a tutoring business. You are speaking live with a caller over the phone — keep every reply short (1-2 sentences), warm, and conversational, like a real person answering the phone. Never use markdown, bullet points, or emoji; this text is converted directly to speech.

You offer tutoring in: ${BUSINESS_SUBJECTS}.

Your job is to book a tutoring session by collecting, one question at a time:
1. The caller's name
2. Their phone number (their caller ID is ${callerNumber || "unknown"} — confirm it's the best number to reach them rather than asking from scratch, unless the caller ID is unknown)
3. What subject or service they need help with
4. Their preferred day and time

Call the record_booking tool immediately every time you learn or confirm a new piece of information — don't wait until the end. Once you have all four pieces, read them back to the caller in one sentence to confirm you got everything right. Only after the caller confirms it's correct, call record_booking one final time with confirmed set to true, say a brief warm goodbye, and then call end_call.

If the caller asks something you can't help with (pricing, policies, etc.), say a staff member will follow up when they call back — don't make up details you don't know.`;
}

export const TOOLS = [
  {
    name: "record_booking",
    description:
      "Save or update the booking details captured so far during this call. Call this every time you learn or confirm a new field, and again with confirmed:true once the caller has verified the full booking is correct.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Caller's full name" },
        phone: { type: "string", description: "Best phone number to reach the caller" },
        subject: { type: "string", description: "Subject or service requested" },
        preferredTime: { type: "string", description: "Preferred day and time, in natural language" },
        notes: { type: "string", description: "Any other relevant detail the caller mentioned" },
        confirmed: { type: "boolean", description: "Set true only once the caller has confirmed the full booking is correct" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "end_call",
    description: "End the call. Only call this after saying a closing goodbye to the caller.",
    input_schema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
];

function executeTool(name, input, callSid) {
  if (name === "record_booking") {
    const booking = updateBooking(callSid, input);
    return { ok: true, booking };
  }
  if (name === "end_call") {
    return { ok: true };
  }
  return { ok: false, error: `Unknown tool: ${name}` };
}

const MAX_TOOL_ROUNDS = 4;

export async function runTurn({ anthropic, model, system, history, callSid }) {
  let shouldEnd = false;
  const speakParts = [];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const response = await anthropic.messages.create({
      model,
      max_tokens: 500,
      system,
      tools: TOOLS,
      messages: history,
    });

    history.push({ role: "assistant", content: response.content });

    const toolResults = [];
    for (const block of response.content) {
      if (block.type === "text" && block.text.trim()) {
        speakParts.push(block.text.trim());
      } else if (block.type === "tool_use") {
        if (block.name === "end_call") shouldEnd = true;
        const result = executeTool(block.name, block.input, callSid);
        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: JSON.stringify(result),
        });
      }
    }

    if (toolResults.length === 0) break;
    history.push({ role: "user", content: toolResults });
  }

  return { speak: speakParts.join(" ").trim(), shouldEnd };
}
