import { after, NextRequest, NextResponse } from 'next/server';
import {
  answersIn,
  applyAnswer,
  applyStatus,
  MAX_WEBHOOK_BYTES,
  sameText,
  sendReplies,
  statusesIn,
  validSignature,
  whatsappConfig,
} from '@/lib/server/whatsapp';
import { autoBookOrder } from '@/lib/server/backend/courier-store';
import { queueOrderPush } from '@/lib/server/push';

// Meta's WhatsApp webhook (added after the port; lib/server/whatsapp.ts): the customers' Confirm taps
// on the order confirmation message (its only button since milestone M0e; a Cancel tap on an older
// message is ignored), and Meta's delivery reports on it (delivered, read, failed). A Confirm that approves an order books it with the courier after answering, when automatic
// booking is on (docs/COURIER.md; a repeated tap or event books nothing more). Set its address in the Meta app (WhatsApp → Configuration) as
// https://<site>/api/whatsapp/webhook, with WHATSAPP_VERIFY_TOKEN as the verify token, and subscribe
// to "messages" (taps and delivery reports both come on it). Nothing here without WhatsApp set up.

// GET: Meta's set-up check (hub.mode=subscribe, our verify token): answers its challenge.
export async function GET(request: NextRequest) {
  const config = whatsappConfig();
  const params = request.nextUrl.searchParams;
  if (!config || !config.verifyToken || params.get('hub.mode') !== 'subscribe' || !sameText(params.get('hub.verify_token') ?? '', config.verifyToken)) {
    return new NextResponse('Forbidden', { status: 403 });
  }
  const challenge = params.get('hub.challenge') ?? '';
  return new NextResponse(challenge.slice(0, 200), { status: 200, headers: { 'Content-Type': 'text/plain' } });
}

// POST: events, signed by Meta with the app secret (X-Hub-Signature-256). Answered 200 once read, so
// Meta doesn't send them again; the replies to customers go after the answer.
export async function POST(request: NextRequest) {
  const config = whatsappConfig();
  if (!config) return new NextResponse('Not found', { status: 404 });
  if (Number(request.headers.get('content-length') ?? 0) > MAX_WEBHOOK_BYTES) return new NextResponse('Too large', { status: 413 });
  const raw = await request.text();
  if (Buffer.byteLength(raw, 'utf8') > MAX_WEBHOOK_BYTES) return new NextResponse('Too large', { status: 413 });
  if (!validSignature(config.appSecret, raw, request.headers.get('x-hub-signature-256'))) return new NextResponse('Unauthorized', { status: 401 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse('Bad request', { status: 400 });
  }
  const replies: { to: string; text: string }[] = [];
  const approved: number[] = [];
  for (const answer of answersIn(config.appSecret, body)) {
    try {
      const reply = await applyAnswer(answer);
      if (reply) replies.push({ to: reply.to, text: reply.text });
      if (reply?.approved) approved.push(answer.orderId);
    } catch (error) {
      // Meta sends the event again on an error answer: a database hiccup is worth a retry.
      console.error(`WhatsApp: the answer to order ${answer.orderId} was not saved:`, error);
      return new NextResponse('Try again', { status: 500 });
    }
  }
  for (const report of statusesIn(body)) {
    try {
      await applyStatus(report);
    } catch (error) {
      console.error(`WhatsApp: the delivery report for message ${report.messageId} was not saved:`, error);
      return new NextResponse('Try again', { status: 500 });
    }
  }
  if (replies.length > 0) after(() => sendReplies(replies));
  for (const orderId of approved) {
    // The mobile app's "confirmed" push (docs/PUSH.md; once per phone), then the courier booking.
    queueOrderPush(orderId, ['confirmed']);
    after(() => autoBookOrder(orderId));
  }
  return new NextResponse(null, { status: 200 });
}
