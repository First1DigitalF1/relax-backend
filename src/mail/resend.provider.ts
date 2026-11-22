import type { AccountEmail, MailProvider, NotificationEmail } from './mail.provider.js';

export const RESEND_API_URL = 'https://api.resend.com/emails';
const TIMEOUT_MS = 10_000;

export interface ResendConfig {
  apiKey: string;
  /** Verified sender, e.g. `Let's Relax <no-reply@your-domain>`. Required; never defaulted. */
  from: string;
  /** Optional https base URL of the storefront for clickable links; without it the email carries the code only. */
  linkBaseUrl?: string | null;
}

type FetchLike = (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'status'>>;

/** `name@domain` or `Display Name <name@domain>`. */
export function isValidMailFrom(value: string): boolean {
  return /^(?:[^<>\r\n]{1,100} <[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)$/.test(value.trim());
}

/** https only, no query or fragment (the token query is appended here). */
export function normalizeLinkBaseUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.search || url.hash) return null;
    return url.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const COPY = {
  EMAIL_VERIFICATION: {
    subject: 'تأكيد بريدك الإلكتروني - ليتس ريلاكس',
    intro: 'شكراً لتسجيلك في ليتس ريلاكس. لتفعيل حسابك يرجى تأكيد بريدك الإلكتروني.',
    action: 'تأكيد البريد الإلكتروني',
    path: '/verify-email',
    validity: 'صالح لمدة 24 ساعة.',
  },
  PASSWORD_RESET: {
    subject: 'إعادة تعيين كلمة المرور - ليتس ريلاكس',
    intro: 'وصلنا طلب لإعادة تعيين كلمة المرور لحسابك. إذا لم تطلبي ذلك يمكنك تجاهل هذه الرسالة.',
    action: 'إعادة تعيين كلمة المرور',
    path: '/reset-password',
    validity: 'صالح لمدة 30 دقيقة.',
  },
} as const;

/**
 * P2: Resend (https://resend.com) over native fetch. Errors never include the API key, recipient, name, token or the
 * provider's response body; this class logs nothing. The caller (CustomerAuthService) catches failures.
 */
export class ResendMailProvider implements MailProvider {
  readonly configured = true;
  private readonly linkBaseUrl: string | null;

  constructor(
    private readonly config: ResendConfig,
    private readonly fetchImpl: FetchLike = (url, init) => fetch(url, init),
  ) {
    if (!config.apiKey || !isValidMailFrom(config.from)) throw new Error('Resend provider requires RESEND_API_KEY and a valid MAIL_FROM.');
    this.linkBaseUrl = normalizeLinkBaseUrl(config.linkBaseUrl);
  }

  async send(message: AccountEmail): Promise<void> {
    await this.post(message.kind, JSON.stringify({ from: this.config.from.trim(), to: [message.to], ...this.render(message) }));
  }

  /** P7: lifecycle notification (Arabic, RTL); the customer name and lines are HTML-escaped. */
  async sendNotification(message: NotificationEmail): Promise<void> {
    const greeting = `مرحباً ${message.recipientName}،`;
    const html = `<div dir="rtl" lang="ar"><p>${escapeHtml(greeting)}</p>${message.lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('')}</div>`;
    const text = [greeting, ...message.lines].join('\n\n');
    await this.post(message.kind, JSON.stringify({ from: this.config.from.trim(), to: [message.to], subject: message.subject, html, text }));
  }

  private async post(kind: string, body: string): Promise<void> {
    let status: number;
    try {
      const res = await this.fetchImpl(RESEND_API_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.config.apiKey}`, 'Content-Type': 'application/json' },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) return;
      status = res.status;
    } catch {
      throw new Error(`Resend request failed for ${kind} email (network error or timeout).`);
    }
    throw new Error(`Resend rejected ${kind} email (HTTP ${status}).`);
  }

  /** Arabic RTL message; the token is URL-safe base64 and is only URI-encoded into the link. */
  render(message: AccountEmail): { subject: string; html: string; text: string } {
    const copy = COPY[message.kind];
    const link = this.linkBaseUrl ? `${this.linkBaseUrl}${copy.path}?token=${encodeURIComponent(message.token)}` : null;
    const name = escapeHtml(message.recipientName);
    const action = link
      ? `<p><a href="${escapeHtml(link)}">${copy.action}</a></p>`
      : `<p>رمز التأكيد:</p><p style="font-family:monospace;direction:ltr">${escapeHtml(message.token)}</p>`;
    const html = `<div dir="rtl" lang="ar"><p>مرحباً ${name}،</p><p>${copy.intro}</p>${action}<p>${copy.validity}</p></div>`;
    const text = [`مرحباً ${message.recipientName}،`, copy.intro, link ?? `رمز التأكيد: ${message.token}`, copy.validity].join('\n\n');
    return { subject: copy.subject, html, text };
  }
}
