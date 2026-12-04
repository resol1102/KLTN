import { z } from 'zod'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import axios from 'axios'
import { toast } from 'sonner'
import { Link, useNavigate } from 'react-router-dom'
import { useState } from 'react'

import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import ForgotPasswordService from '@/services/forgotPasswordService'

const formSchema = z.object({
  email: z.string().email({ message: 'Invalid email address' }),
})

export default function ForgotPasswordForm() {
  const navigate = useNavigate()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: '',
    },
  })

  async function onSubmit(values: z.infer<typeof formSchema>) {
    setIsSubmitting(true)
    try {
      const normalizedEmail = values.email.trim().toLowerCase()
      const response = await ForgotPasswordService.sendOtp(normalizedEmail)
      if (response.data.success) {
        toast.success(response.data.message || 'Verification code sent to your email')
        sessionStorage.setItem('resetEmail', normalizedEmail)
        sessionStorage.setItem('resetOtpSentAt', String(Date.now()))
        navigate('/verify-otp')
      } else {
        toast.error(response.data.errorMessage || 'Failed to send OTP')
      }
    } catch (error) {
      const message = axios.isAxiosError<{ message?: string; errorMessage?: string }>(error)
        ? error.response?.data?.message || error.response?.data?.errorMessage
        : undefined
      toast.error(message || 'Failed to send OTP. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className='flex min-h-[40vh] items-center justify-center px-4 w-full'>
      <Card className='w-full'>
        <CardHeader>
          <CardTitle className='text-2xl'>Forgot Password</CardTitle>
          <CardDescription>Enter your email to receive a 6-digit verification code</CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className='space-y-6'>
              <FormField
                control={form.control}
                name='email'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl>
                      <Input placeholder='johndoe@mail.com' {...field} className='w-full' />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button type='submit' className='w-full' disabled={isSubmitting}>
                {isSubmitting ? 'Sending...' : 'Send OTP'}
              </Button>
              <div className='text-center text-sm'>
                <Link to='/login' className='text-muted-foreground hover:underline'>
                  Back to Login
                </Link>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  )
}
