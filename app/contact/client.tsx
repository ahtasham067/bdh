'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Send } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { StoreInfoCards } from '@/components/home/visit-us';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { PageHead, sectionHeading } from '@/components/ink/page-head';
import { StoreShell } from '@/components/ink/store-shell';
import { FAQ_PATH, faqText, type FaqEntry } from '@/lib/faq';
import { errorMessage, thrownErrorMessage } from '@/lib/client/errors';
import { trackPixel } from '@/lib/client/meta-pixel';
import { outletAddress, STORE_CONTACT, STORE_OUTLETS, STORE_PIN } from '@/lib/store-contact';
import type { StoreHours } from '@/lib/store-hours';
import { BRAND } from '@/lib/brand';

// The email service failing is no reason to lose the customer: point them to the phone instead.
const NOT_SENT = `Your message couldn't be sent right now. Please try again later, or call or WhatsApp us on ${STORE_CONTACT.phoneDisplay}.`;
const SEND_MESSAGE = { action: 'send your message', byStatus: { 500: NOT_SENT, 502: NOT_SENT, 503: NOT_SENT } };

/** `faq`: a few of the FAQ page's questions (lib/faq.ts), shown with a link to the rest. */
export default function ContactPage({ faq, storeHours }: { faq: FaqEntry[]; storeHours?: StoreHours }) {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    subject: '',
    message: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<{
    type: 'success' | 'error' | null;
    message: string;
  }>({ type: null, message: '' });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitStatus({ type: null, message: '' });

    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(formData),
      });

      const data = await response.json().catch(() => null);

      if (response.ok) {
        trackPixel('Lead', { content_name: 'Contact form' });
        setSubmitStatus({
          type: 'success',
          message: data?.message || 'Your message has been sent successfully!',
        });
        setFormData({
          name: '',
          email: '',
          subject: '',
          message: '',
        });
      } else {
        setSubmitStatus({
          type: 'error',
          message: errorMessage(response.status, data, SEND_MESSAGE),
        });
      }
    } catch (error) {
      setSubmitStatus({
        type: 'error',
        message: thrownErrorMessage(error, SEND_MESSAGE),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <StoreShell>
      <PageHead
        title={`Contact ${BRAND.name}, Sahiwal`}
        lead="Reach out to our store for inquiries, orders, or any questions about our products. We're here to help with all your stationery and household needs."
      />

      <div className="ink-container flex flex-col gap-16 pb-20 pt-12">
        <section aria-labelledby="store-details">
          {/* Named for the page outline (the cards' titles are h3s); the cards say it visually. */}
          <h2 id="store-details" className="sr-only">
            Visit or call us
          </h2>
          <StoreInfoCards storeHours={storeHours} />
        </section>

        <div className="grid grid-cols-1 gap-10 lg:grid-cols-2 lg:gap-8">
          <section className="flex flex-col gap-6">
            <h2 className={sectionHeading}>Send us a message</h2>
            <form onSubmit={handleSubmit} className="flex flex-col gap-5 rounded-card bg-surface shadow-(--shadow-card) p-6 sm:p-7">
              <Field label="Name *" htmlFor="name">
                <Input id="name" name="name" type="text" autoComplete="name" value={formData.name} onChange={handleChange} placeholder="Your name" required />
              </Field>
              <Field label="Email *" htmlFor="email">
                <Input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  value={formData.email}
                  onChange={handleChange}
                  placeholder="your.email@example.com"
                  required
                />
              </Field>
              <Field label="Subject *" htmlFor="subject">
                <Input
                  id="subject"
                  name="subject"
                  type="text"
                  value={formData.subject}
                  onChange={handleChange}
                  placeholder="What is this regarding?"
                  required
                />
              </Field>
              <Field label="Message *" htmlFor="message">
                <Textarea
                  id="message"
                  name="message"
                  value={formData.message}
                  onChange={handleChange}
                  placeholder="Your message..."
                  required
                  rows={6}
                  className="resize-none"
                />
              </Field>

              {submitStatus.type && <Notice tone={submitStatus.type}>{submitStatus.message}</Notice>}

              <button type="submit" disabled={submitting} className={inkButton({ tone: 'solid', size: 'lg', className: 'w-full' })}>
                <Send size={18} strokeWidth={2} aria-hidden="true" />
                {submitting ? 'Sending...' : 'Send message'}
              </button>
            </form>
          </section>

          <section className="flex flex-col gap-6">
            <h2 className={sectionHeading}>Find us on the map</h2>
            <div className="flex grow flex-col overflow-hidden rounded-card bg-surface shadow-(--shadow-card)">
              <iframe
                title={`${BRAND.name} map`}
                src={`https://www.google.com/maps?q=${STORE_PIN.lat},${STORE_PIN.lng}&z=16&output=embed`}
                className="h-[22rem] w-full grow border-0 bg-tint-stone lg:h-auto lg:min-h-[22rem]"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
              <div className="flex flex-col gap-3 border-t border-line p-5 sm:flex-row sm:items-center sm:justify-between">
                <address className="flex flex-col gap-1 text-[15px] not-italic leading-[1.5] text-ink-soft">
                  {STORE_OUTLETS.map((outlet) => (
                    <span key={outlet.name}>{outletAddress(outlet)}</span>
                  ))}
                </address>
                <a
                  href={STORE_CONTACT.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={inkButton({ tone: 'outline', size: 'md', className: 'shrink-0' })}
                >
                  Open in Google Maps
                </a>
              </div>
            </div>
          </section>
        </div>

        <section className="flex flex-col gap-6">
          <h2 className={sectionHeading}>Frequently asked questions</h2>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {faq.map((entry) => (
              <div key={entry.id} className="flex flex-col gap-3 rounded-card bg-surface shadow-(--shadow-card) p-6 sm:p-7">
                <h3 className="font-display text-[17px] font-black leading-[1.2]">{entry.question}</h3>
                <p className="text-[16px] leading-[1.6] text-ink-soft">{faqText(entry)}</p>
              </div>
            ))}
          </div>
          <Link href={FAQ_PATH} className={`${inkLink} inline-flex min-h-11 items-center self-start text-[16px]`}>
            See all questions about ordering
          </Link>
        </section>
      </div>
    </StoreShell>
  );
}
