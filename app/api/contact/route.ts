import { NextRequest, NextResponse } from 'next/server';
import { contactRecipient, emailFrom, resendClient } from '@/lib/server/email';
import { limitRequest, RATE_RULES } from '@/lib/server/rate-limit';

// The contact form: emails the message to the shop (CONTACT_EMAIL_TO), with the sender as Reply-To.

/** The longest each field may be, in characters. */
const MAX_LENGTH = { name: 100, email: 254, subject: 150, message: 5000 } as const;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { name, email, subject, message } = body ?? {};

    // Validate required fields
    if (!name || !email || !subject || !message) {
      return NextResponse.json(
        { message: 'All fields are required' },
        { status: 400 }
      );
    }
    if ([name, email, subject, message].some((value) => typeof value !== 'string')) {
      return NextResponse.json({ message: 'Please fill in every field with text.' }, { status: 400 });
    }
    const tooLong = (Object.keys(MAX_LENGTH) as (keyof typeof MAX_LENGTH)[]).find((field) => String(body[field]).length > MAX_LENGTH[field]);
    if (tooLong) {
      return NextResponse.json(
        { message: `The ${tooLong} is too long. Please keep it under ${MAX_LENGTH[tooLong]} characters.` },
        { status: 422 }
      );
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return NextResponse.json(
        { message: 'Invalid email address' },
        { status: 400 }
      );
    }

    // Messages per address, so the form can't be used to spam the shop or use up the email quota.
    const limited = await limitRequest(request, RATE_RULES.contact);
    if (limited) return limited;

    const resend = resendClient();
    const recipient = contactRecipient();
    if (!resend || !recipient) {
      console.error('The contact form is not configured (RESEND_API_KEY / CONTACT_EMAIL_TO)');
      return NextResponse.json(
        { message: 'Email service is not configured. Please contact the administrator.' },
        { status: 500 }
      );
    }

    // Send email using Resend
    try {
      const { error } = await resend.emails.send({
        from: emailFrom('Contact Form'),
        to: recipient,
        replyTo: email,
        subject: `Contact Form: ${subject.replace(/[\r\n]+/g, ' ')}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
            <h2 style="color: #0F1D19; border-bottom: 2px solid #065F46; padding-bottom: 10px;">
              New Contact Form Submission
            </h2>
            <div style="background-color: #F7FAF9; padding: 20px; border-radius: 8px; margin-top: 20px;">
              <p style="margin: 10px 0;"><strong style="color: #065F46;">Name:</strong> ${escapeHtml(name)}</p>
              <p style="margin: 10px 0;"><strong style="color: #065F46;">Email:</strong> <a href="mailto:${escapeHtml(email)}" style="color: #065F46;">${escapeHtml(email)}</a></p>
              <p style="margin: 10px 0;"><strong style="color: #065F46;">Subject:</strong> ${escapeHtml(subject)}</p>
            </div>
            <div style="margin-top: 20px; padding: 20px; background-color: #ffffff; border-left: 4px solid #065F46;">
              <h3 style="color: #0F1D19; margin-top: 0;">Message:</h3>
              <p style="color: #2F403A; line-height: 1.6; white-space: pre-wrap;">${escapeHtml(message)}</p>
            </div>
            <div style="margin-top: 20px; padding-top: 20px; border-top: 1px solid #DFE8E4; color: #46574F; font-size: 12px;">
              <p>This email was sent from the contact form on your website.</p>
              <p>You can reply directly to this email to respond to ${escapeHtml(name)}.</p>
            </div>
          </div>
        `,
      });

      if (error) {
        console.error('Resend API error:', error);
        return NextResponse.json(
          { message: 'Failed to send email. Please try again later.' },
          { status: 500 }
        );
      }

      return NextResponse.json(
        { message: 'Your message has been sent successfully!' },
        { status: 200 }
      );
    } catch (emailError: unknown) {
      console.error('Error sending email:', emailError);
      return NextResponse.json(
        { message: 'An error occurred while sending your message. Please try again later.' },
        { status: 500 }
      );
    }
  } catch (error) {
    console.error('Error processing contact form:', error);
    return NextResponse.json(
      { message: 'An error occurred while processing your request' },
      { status: 500 }
    );
  }
}

// Helper function to escape HTML to prevent XSS attacks
function escapeHtml(text: string): string {
  const map: { [key: string]: string } = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
  };
  return text.replace(/[&<>"']/g, (m) => map[m]);
}
