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

  const rawFrom = process.env.SMTP_FROM || ''
  const fromAddress = rawFrom.includes('@') ? rawFrom : `"${rawFrom}" <${process.env.SMTP_USER}>`

  try {
    await getTransporter().sendMail({
      from: fromAddress,
      to,
      subject,
      text,
      html: `<p>Your HDmoVie verification code is <strong>${otp}</strong>.</p><p>Use it to ${action}. It expires in ${validMinutes} minutes.</p><p>If you did not request this, you can ignore this email.</p>`,
    })
  } catch (error) {
    console.error('SMTP sendMail error:', error)
    throw new Error('Email delivery failed. Check the SMTP settings and try again.')
  }
}
