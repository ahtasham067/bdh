import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import { emailFrom, resendClient } from '@/lib/server/email';
import { limitRequest, RATE_RULES } from '@/lib/server/rate-limit';
import { siteUrl } from '@/lib/site';
import { BRAND } from '@/lib/brand';

// Requests a password reset: the backend makes a single-use Supabase recovery token for the account
// with that email (if any), and the link goes to that address. The answer is the same whether or not
// the account exists.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const email = typeof body?.email === 'string' ? body.email.trim() : body?.email;

    // Validate email format
    if (email) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (typeof email !== 'string' || email.length > 254 || !emailRegex.test(email)) {
        return NextResponse.json(
          { message: 'Invalid email address' },
          { status: 400 }
        );
      }
    }

    // Requests per address, and reset emails per recipient (nobody can flood someone's inbox).
    const limited =
      (await limitRequest(request, RATE_RULES.resetRequestIp)) ||
      (typeof email === 'string' && email ? await limitRequest(request, RATE_RULES.resetRequestEmail, email) : null);
    if (limited) return limited;

    // 1) Get a reset token from the backend
    const response = await backendFetch(`/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });

    const data = await response.json();

    if (!response.ok) {
      return NextResponse.json(data, { status: response.status });
    }

    // 2) If token exists, send email with Resend
    if (data.reset_token && email) {
      const resend = resendClient();
      if (!resend) {
        console.error('Resend API key is not configured');
        return NextResponse.json(
          { message: 'Email service is not configured. Please contact the administrator.' },
          { status: 500 }
        );
      }

      const resetUrl = `${siteUrl()}/reset-password?token=${encodeURIComponent(data.reset_token)}`;

      try {
        const { error } = await resend.emails.send({
          from: emailFrom(BRAND.name),
          to: email,
          subject: 'Reset your password',
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
              <h2 style="color: #333; border-bottom: 2px solid #4F46E5; padding-bottom: 10px;">
                Reset Your Password
              </h2>
              <p style="color: #666; line-height: 1.6; margin: 20px 0;">
                You requested to reset your password for your ${BRAND.name} account.
              </p>
              <div style="text-align: center; margin: 30px 0;">
                <a href="${resetUrl}" style="display: inline-block; padding: 12px 24px; background-color: #4F46E5; color: white; text-decoration: none; border-radius: 6px; font-weight: 600;">
                  Reset Password
                </a>
              </div>
              <p style="color: #666; font-size: 14px; line-height: 1.6;">
                Or copy and paste this link into your browser:<br/>
                <a href="${resetUrl}" style="color: #4F46E5; word-break: break-all;">${resetUrl}</a>
              </p>
              <div style="margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb; color: #6b7280; font-size: 12px;">
                <p style="margin: 5px 0;">This link will expire in 2 hours.</p>
                <p style="margin: 5px 0;">If you didn't request this password reset, please ignore this email.</p>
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
      } catch (emailError: unknown) {
        console.error('Error sending password reset email:', emailError);
        return NextResponse.json(
          { message: 'An error occurred while sending the reset email. Please try again later.' },
          { status: 500 }
        );
      }
    }

    // 3) Always return success message (don't reveal if user exists)
    return NextResponse.json({
      message: 'If an account exists with that email, a reset link has been sent.'
    }, { status: 200 });
  } catch (error) {
    console.error('Error processing forgot password request:', error);
    return NextResponse.json(
      { message: 'An error occurred while requesting password reset. Please try again.' },
      { status: 500 }
    );
  }
}
