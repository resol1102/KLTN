import { useEffect, useMemo, useRef, useState } from 'react'
import { TagType } from '@/types'
import { Text } from './ui/typography'
import { tagService } from '@/services/tagService'
import { toast } from 'sonner'

type TagInputProps = {
  dbTags: TagType[]
  initialTags?: TagType[]
  onChange?: (tags: TagType[]) => void
}

export default function TagInput({ dbTags, initialTags = [], onChange }: TagInputProps) {
  const [tagQuery, setTagQuery] = useState('')
  const [selectedTags, setSelectedTags] = useState<TagType[]>(initialTags)
  const [allTags, setAllTags] = useState<TagType[]>(dbTags)
  const [isShowingTagSuggest, setIsShowingTagSuggest] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const tagInputRef = useRef<HTMLDivElement>(null)

  useEffect(() => setAllTags(dbTags), [dbTags])

  useEffect(() => {
    if (initialTags && initialTags.length > 0) {
      setSelectedTags(initialTags)
    }
  }, [initialTags])

  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  useEffect(() => {
    onChangeRef.current?.(selectedTags)
  }, [selectedTags])

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (tagInputRef.current && !tagInputRef.current.contains(event.target as Node)) {
        setIsShowingTagSuggest(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const toggleTag = (tag: TagType) => {
    setSelectedTags((current) =>
      current.some((selected) => selected.id === tag.id)
        ? current.filter((selected) => selected.id !== tag.id)
        : [...current, tag],
    )
  }

  const normalizedQuery = tagQuery.trim()
  const filteredTags = useMemo(
    () => allTags.filter((tag) => tag.name?.toLowerCase().includes(normalizedQuery.toLowerCase())),
    [allTags, normalizedQuery],
  )
  const exactTagExists = allTags.some((tag) => tag.name?.toLowerCase() === normalizedQuery.toLowerCase())

  const createNewTag = async () => {
    if (!normalizedQuery || isCreating) return
    setIsCreating(true)
    try {
      const newTag = await tagService.createTag({ name: normalizedQuery })
      setAllTags((current) => (current.some((tag) => tag.id === newTag.id) ? current : [...current, newTag]))
      setSelectedTags((current) => (current.some((tag) => tag.id === newTag.id) ? current : [...current, newTag]))
      setTagQuery('')
      setIsShowingTagSuggest(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Cannot create tag')
    } finally {
      setIsCreating(false)
    }
  }

  return (
    <div className='w-full relative' ref={tagInputRef}>
      <Text body={5} className='mb-1 text-gray-400'>Topics (optional)</Text>
      <div className='flex flex-wrap gap-2 bg-secondary-dark px-2 py-2 rounded-md'>
        {selectedTags.map((tag) => (
          <button
            key={tag.id}
            type='button'
            className='flex items-center gap-1 border border-white text-white hover:border-primary-yellow hover:text-primary-yellow px-2 rounded-md text-sm'
            onClick={() => toggleTag(tag)}
            aria-label={`Remove ${tag.name}`}
          >
            #{tag.name} ×
          </button>
        ))}
        <input
          type='text'
          className='bg-transparent text-sm outline-none text-white min-w-24 flex-1'
          placeholder='Search or create a topic'
          value={tagQuery}
          onChange={(event) => setTagQuery(event.target.value)}
          onFocus={() => setIsShowingTagSuggest(true)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              if (filteredTags[0]) toggleTag(filteredTags[0])
              else if (!exactTagExists) void createNewTag()
              setTagQuery('')
            }
          }}
        />
      </div>
      {isShowingTagSuggest && normalizedQuery && (
        <div className='absolute top-full left-0 mt-1 w-full bg-secondary-dark border border-tertiary-dark rounded-lg shadow z-10 max-h-48 overflow-y-auto'>
          {filteredTags.map((tag) => (
            <button
              key={tag.id}
              type='button'
              onClick={() => {
                toggleTag(tag)
                setTagQuery('')
                setIsShowingTagSuggest(false)
              }}
              className='block w-full text-left px-3 py-2 hover:bg-tertiary-dark text-white rounded-lg'
            >
              #{tag.name}
            </button>
          ))}
          {!exactTagExists && (
            <button
              type='button'
              disabled={isCreating}
              onClick={() => void createNewTag()}
              className='block w-full text-left px-3 py-2 hover:bg-tertiary-dark text-white rounded-lg disabled:opacity-50'
            >
              {isCreating ? 'Creating…' : `Create #${normalizedQuery}`}
              <Text body={5} className='text-gray-400'>A new topic will be added to the tag list</Text>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
