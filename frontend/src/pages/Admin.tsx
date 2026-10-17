import AppSidebar from '@/components/AppSidebar'
import { SidebarProvider } from '@/components/ui/sidebar'
import AdminChatbot from '@/components/admin/AdminChatbot'

const Admin = () => {
  return (
    <div className='bg-white'>
      <SidebarProvider>
        <AppSidebar />
      </SidebarProvider>
      <AdminChatbot />
    </div>
  )
}

export default Admin
