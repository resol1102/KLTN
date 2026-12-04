import nodemailer from 'nodemailer'

export type VerificationPurpose = 'REGISTER' | 'RESET_PASSWORD'

function getTransporter(): nodemailer.Transporter {
  const host = process.env.SMTP_HOST
  const port = Number(process.env.SMTP_PORT || 587)
  const user = process.env.SMTP_USER
  const pass = process.env.SMTP_PASSWORD

  if (!host || !user || !pass || !process.env.SMTP_FROM || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, and SMTP_FROM.')
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE.toLowerCase() === 'true' : port === 465,
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  })
}

export async function sendOtpEmail(
  to: string,
  otp: string,
  purpose: VerificationPurpose,
  validMinutes = 5,
): Promise<void> {
  const isRegistration = purpose === 'REGISTER'
  const subject = isRegistration ? 'Verify your HDmoVie email' : 'Reset your HDmoVie password'
  const action = isRegistration ? 'verify your email address' : 'reset your password'
  const text = `Your HDmoVie verification code is ${otp}. Use it to ${action}. The code expires in ${validMinutes} minutes.`
  const html = `<p>Your HDmoVie verification code is <strong>${otp}</strong>.</p><p>Use it to ${action}. It expires in ${validMinutes} minutes.</p><p>If you did not request this, you can ignore this email.</p>`

  const rawFrom = process.env.SMTP_FROM || ''
  const senderEmail = rawFrom.includes('@') ? rawFrom : process.env.SMTP_USER || 'no-reply@hdmovie.app'
  const fromAddress = rawFrom.includes('@') ? rawFrom : `"${rawFrom || 'HDmoVie'}" <${senderEmail}>`

  // Render Free blocks outbound SMTP ports (25/465/587); prefer HTTPS email APIs when configured.
  const mailWebhookUrl = process.env.MAIL_WEBHOOK_URL?.trim()
  if (mailWebhookUrl) {
    const res = await fetch(mailWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: process.env.MAIL_WEBHOOK_SECRET || '',
        to,
        subject,
        text,
        html,
        name: rawFrom && !rawFrom.includes('@') ? rawFrom : 'HDmoVie',
      }),
    })
    const bodyText = await res.text()
    if (!res.ok) {
      console.error('Mail webhook send error:', res.status, bodyText)
      throw new Error('Email delivery failed. Check the email provider settings and try again.')
    }
    let parsed: { ok?: boolean; error?: string } | null = null
    try {
      parsed = JSON.parse(bodyText) as { ok?: boolean; error?: string }
    } catch {
      // Non-JSON 200 response is treated as success if HTTP status is ok
    }
    if (parsed && parsed.ok === false) {
      console.error('Mail webhook returned error:', parsed.error)
      throw new Error('Email delivery failed. Check the email provider settings and try again.')
    }
    return
  }

  const brevoApiKey = process.env.BREVO_API_KEY?.trim()
  if (brevoApiKey) {
    const senderName = rawFrom && !rawFrom.includes('@') ? rawFrom : 'HDmoVie'
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': brevoApiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html,
      }),
    })
    if (!res.ok) {
      const body = await res.text()
      console.error('Brevo API send error:', res.status, body)
      throw new Error('Email delivery failed. Check the email provider settings and try again.')
    }
    return
  }

  const resendApiKey = process.env.RESEND_API_KEY?.trim()
  if (resendApiKey) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [to],
        subject,
        text,
        html,
      }),
    })
    if (!res.ok) {
      const body = await res.text()
      console.error('Resend API send error:', res.status, body)
      throw new Error('Email delivery failed. Check the email provider settings and try again.')
    }
    return
  }

  try {
    await getTransporter().sendMail({
      from: fromAddress,
      to,
      subject,
      text,
      html,
    })
  } catch (error) {
    console.error('SMTP sendMail error:', error)
    throw new Error('Email delivery failed. Check the SMTP settings and try again.')
  }
}
