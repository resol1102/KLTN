import { FormEvent, useState } from 'react'
import { changePassword } from '@/services/profileService'
import { Button } from '@/components/ui/button'
import { PasswordInput } from '@/components/ui/password-input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'

type Props = { userId: string }

export default function ChangePasswordModal({ userId }: Props) {
  const [open, setOpen] = useState(false)
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [repassword, setRepassword] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/\d/.test(newPassword) || !/[^A-Za-z0-9]/.test(newPassword)) {
      toast.error('Password must be at least 8 characters and include uppercase, lowercase, number, and symbol.')
      return
    }
    if (newPassword !== repassword) {
      toast.error('New passwords do not match.')
      return
    }

    setIsSaving(true)
    try {
      await changePassword(userId, oldPassword, newPassword, repassword)
      toast.success('Password updated.')
      setOldPassword('')
      setNewPassword('')
      setRepassword('')
      setOpen(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update password.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type='button' variant='outline' className='border-tertiary-dark bg-secondary-dark text-white cursor-pointer'>Change password</Button>
      </DialogTrigger>
      <DialogContent className='bg-secondary-dark border-tertiary-dark text-white sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>Change password</DialogTitle>
          <DialogDescription>Use at least 8 characters with uppercase, lowercase, a number, and a symbol.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className='space-y-4'>
          <PasswordInput
            autoComplete='current-password'
            placeholder='Current password'
            value={oldPassword}
            onChange={(event) => setOldPassword(event.target.value)}
            required
            className='bg-transparent border-tertiary-dark text-white'
          />
          <PasswordInput
            autoComplete='new-password'
            placeholder='New password'
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            required
            className='bg-transparent border-tertiary-dark text-white'
          />
          <PasswordInput
            autoComplete='new-password'
            placeholder='Confirm new password'
            value={repassword}
            onChange={(event) => setRepassword(event.target.value)}
            required
            className='bg-transparent border-tertiary-dark text-white'
          />
          <Button type='submit' className='w-full bg-primary-yellow text-black cursor-pointer' disabled={isSaving}>
            {isSaving && <Loader2 className='mr-2 h-4 w-4 animate-spin' />}
            Save password
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
