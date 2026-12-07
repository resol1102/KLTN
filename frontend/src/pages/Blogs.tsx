import { useEffect, useState } from 'react'
import { jwtDecode } from 'jwt-decode'
import ListBlogs from '@/components/ListBlogs'
import WriteBlogTextEditor from '@/components/WriteBlogTextEditor'
import Wrapper from '@/components/shared/Wrapper'
import { getProfile } from '@/services/profileService'

const Blogs = () => {
  const [userId, setUserId] = useState<string>()
  const [userFullName, setUserFullName] = useState<string>()

  useEffect(() => {
    const token = localStorage.getItem('access-token')
    if (!token) {
      setUserId(undefined)
      setUserFullName(undefined)
      return
    }

    try {
      const decoded = jwtDecode<{ id?: string }>(token)
      if (!decoded.id) return
      setUserId(decoded.id)
      getProfile(decoded.id)
        .then((profile) => setUserFullName(profile.user.fullName))
        .catch(() => setUserFullName(undefined))
    } catch {
      setUserId(undefined)
      setUserFullName(undefined)
    }
  }, [])

  return (
    <div>
      <Wrapper className='lg:px-[200px] px-5 pt-28'>
        <ListBlogs
          userId={userId}
          showSearchBar={false}
          composer={userId ? <WriteBlogTextEditor userFullName={userFullName ?? 'You'} /> : undefined}
        />
      </Wrapper>
    </div>
  )
}

export default Blogs