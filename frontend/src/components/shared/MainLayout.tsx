import { Outlet } from 'react-router-dom'
import Header from '../Header'
import Footer from '../Footer'
import MovieAssistant from '@/components/MovieAssistant'

const MainLayout = () => {
  return (
    <>
      <Header />
      <Outlet />
      <Footer />
      <MovieAssistant />
    </>
  )
}

export default MainLayout
