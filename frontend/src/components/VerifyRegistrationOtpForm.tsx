import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import axios from 'axios'
import { toast } from 'sonner'
import { useNavigate } from 'react-router-dom'

import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator } from '@/components/ui/input-otp'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import RegistrationVerificationService from '@/services/registrationVerificationService'

const otpSchema = z.object({ otp: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code') })

export default function VerifyRegistrationOtpForm() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isResending, setIsResending] = useState(false)
  const [resendSeconds, setResendSeconds] = useState(0)

  useEffect(() => {
    const pendingEmail = sessionStorage.getItem('registrationEmail')
    if (!pendingEmail) {
      toast.error('Start by filling in the registration form')
      navigate('/register')
      return
    }
    setEmail(pendingEmail)
    const sentAt = Number(sessionStorage.getItem('registrationOtpSentAt') || Date.now())
    setResendSeconds(Math.max(0, 60 - Math.floor((Date.now() - sentAt) / 1000)))
  }, [navigate])

  useEffect(() => {
    if (resendSeconds <= 0) return
    const timer = window.setTimeout(() => setResendSeconds((seconds) => seconds - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [resendSeconds])

  const form = useForm<z.infer<typeof otpSchema>>({
    resolver: zodResolver(otpSchema),
    defaultValues: { otp: '' },
  })

  async function onSubmit(values: z.infer<typeof otpSchema>) {
    if (!email || isSubmitting) return
    setIsSubmitting(true)
    try {
      const { data } = await RegistrationVerificationService.verify(email, values.otp)
      sessionStorage.removeItem('registrationEmail')
      sessionStorage.removeItem('registrationOtpSentAt')
      toast.success(data.message)
      navigate('/login')
    } catch (error) {
      const message = axios.isAxiosError<{ message?: string }>(error)
        ? error.response?.data?.message
        : undefined
      toast.error(message || 'Could not verify the code. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function resendCode() {
    if (!email || isResending || resendSeconds > 0) return
    setIsResending(true)
    try {
      const { data } = await RegistrationVerificationService.resend(email)
      sessionStorage.setItem('registrationOtpSentAt', String(Date.now()))
      setResendSeconds(60)
      form.reset({ otp: '' })
      toast.success(data.message)
    } catch (error) {
      const message = axios.isAxiosError<{ message?: string }>(error)
        ? error.response?.data?.message
        : undefined
      toast.error(message || 'Could not resend the code. Please try again.')
    } finally {
      setIsResending(false)
    }
  }

  return (
    <Card className='w-full'>
      <CardHeader>
        <CardTitle className='text-2xl'>Verify your email</CardTitle>
        <CardDescription>Enter the 6-digit code sent to {email || 'your email'}.</CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className='space-y-6'>
            <FormField
              control={form.control}
              name='otp'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Verification code</FormLabel>
                  <FormControl>
                    <InputOTP maxLength={6} {...field}>
                      <InputOTPGroup>
                        <InputOTPSlot index={0} />
                        <InputOTPSlot index={1} />
                        <InputOTPSlot index={2} />
                      </InputOTPGroup>
                      <InputOTPSeparator />
                      <InputOTPGroup>
                        <InputOTPSlot index={3} />
                        <InputOTPSlot index={4} />
                        <InputOTPSlot index={5} />
                      </InputOTPGroup>
                    </InputOTP>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type='submit' className='w-full' disabled={isSubmitting || !email}>
              {isSubmitting ? 'Verifying...' : 'Verify and create account'}
            </Button>
            <Button
              type='button'
              variant='outline'
              className='w-full'
              onClick={() => void resendCode()}
              disabled={isResending || resendSeconds > 0 || !email}
            >
              {isResending ? 'Sending...' : resendSeconds > 0 ? `Resend code in ${resendSeconds}s` : 'Resend code'}
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  )
}
