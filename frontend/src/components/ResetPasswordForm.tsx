import { z } from 'zod'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import axios from 'axios'
import { toast } from 'sonner'
import { Link, useNavigate } from 'react-router-dom'
import { useState, useEffect } from 'react'

import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PasswordInput } from '@/components/ui/password-input'
import ForgotPasswordService from '@/services/forgotPasswordService'

const formSchema = z
  .object({
    password: z
      .string()
      .min(8, 'At least 8 characters')
      .regex(
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/,
        'Use uppercase, lowercase, a number, and a special character',
      ),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  })

export default function ResetPasswordForm() {
  const navigate = useNavigate()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [email, setEmail] = useState<string>('')
  const [resetToken, setResetToken] = useState<string>('')

  useEffect(() => {
    const storedEmail = sessionStorage.getItem('resetEmail')
    const storedGrant = sessionStorage.getItem('resetGrant')
    if (!storedEmail || !storedGrant) {
      toast.error('Please complete the verification process')
      navigate('/forgot-password')
      return
    }
    setEmail(storedEmail)
    setResetToken(storedGrant)
  }, [navigate])

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      password: '',
      confirmPassword: '',
    },
  })

  async function onSubmit(values: z.infer<typeof formSchema>) {
    if (!email || !resetToken) return

    setIsSubmitting(true)
    try {
      const response = await ForgotPasswordService.resetPassword(email, resetToken, values.password)
      if (response.data.success) {
        toast.success(response.data.message || 'Password reset successfully')
        sessionStorage.removeItem('resetEmail')
        sessionStorage.removeItem('resetGrant')
        sessionStorage.removeItem('resetOtpSentAt')
        navigate('/login')
      } else {
        toast.error(response.data.errorMessage || 'Failed to reset password')
      }
    } catch (error) {
      const message = axios.isAxiosError<{ message?: string; errorMessage?: string }>(error)
        ? error.response?.data?.message || error.response?.data?.errorMessage
        : undefined
      toast.error(message || 'Failed to reset password. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className='flex min-h-[40vh] items-center justify-center px-4'>
      <Card className='mx-auto w-full'>
        <CardHeader>
          <CardTitle className='text-2xl'>Reset Password</CardTitle>
          <CardDescription>Enter your new password below</CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className='space-y-6'>
              <FormField
                control={form.control}
                name='password'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>New Password</FormLabel>
                    <FormControl>
                      <PasswordInput placeholder='******' {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='confirmPassword'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Confirm Password</FormLabel>
                    <FormControl>
                      <PasswordInput placeholder='******' {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button type='submit' className='w-full' disabled={isSubmitting}>
                {isSubmitting ? 'Resetting...' : 'Reset Password'}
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
