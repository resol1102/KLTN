import 'dotenv/config'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const TMDB_API_BASE = 'https://api.themoviedb.org/3'
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p'
const FETCH_CONCURRENCY = 4
const MAX_CAST_PER_MOVIE = 10

type CliOptions = {
  count: number
  sort: 'popularity' | 'top_rated'
  language: string
  output: string
}

type DiscoverMovie = {
  id: number
  title: string
  overview: string
  poster_path: string | null
  release_date: string
}

type TmdbMovieDetails = DiscoverMovie & {
  backdrop_path: string | null
  vote_average: number
  vote_count: number
  genres: { id: number; name: string }[]
  credits?: { cast?: { id: number; name: string; profile_path: string | null }[] }
  videos?: { results?: { site: string; type: string; key: string; official: boolean }[] }
}

type MovieExport = {
  tmdbId: number
  movie: {
    title: string
    description: string
    releaseYear: string
    trailerSource: string
    trailerTranscript: null
    posterSource: string
    backdropSource: string
    voteAvg: number
    voteCount: number
    genres: { name: string }[]
    casts: { name: string; profilePath: string }[]
  }
}

function parseOptions(args: string[]): CliOptions {
  const options: CliOptions = {
    count: 1000,
    sort: 'popularity',
    language: 'en-US',
    output: 'data/tmdb-movies.json',
  }

  for (const arg of args) {
    const [key, value] = arg.replace(/^--/, '').split('=', 2)
    if (key === 'count' && value) options.count = Number(value)
    else if (key === 'sort' && (value === 'popularity' || value === 'top_rated')) options.sort = value
    else if (key === 'language' && value) options.language = value
    else if (key === 'out' && value) options.output = value
    else throw new Error(`Unknown or invalid option: ${arg}`)
  }

  if (!Number.isInteger(options.count) || options.count < 500 || options.count > 2000) {
    throw new Error('--count must be an integer between 500 and 2000')
  }
  return options
}

const delay = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds))

async function tmdbGet<T>(resource: string): Promise<T> {
  const token = process.env.TMDB_ACCESS_TOKEN
  if (!token) throw new Error('TMDB_ACCESS_TOKEN is missing from backend/.env')

  // TMDb supports either a v4 Read Access Token (JWT) in the Bearer header or a v3 API key query parameter.
  const isReadAccessToken = token.split('.').length === 3
  const url = new URL(`${TMDB_API_BASE}${resource}`)
  const headers: Record<string, string> = { accept: 'application/json' }
  if (isReadAccessToken) headers.Authorization = `Bearer ${token}`
  else url.searchParams.set('api_key', token)

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(30_000),
    })
    if (response.ok) return (await response.json()) as T

    const body = await response.text()
    if ((response.status === 429 || response.status >= 500) && attempt < 4) {
      const retryAfter = Number(response.headers.get('retry-after'))
      await delay(retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt)
      continue
    }
    throw new Error(`TMDb request failed (${response.status}): ${body.slice(0, 300)}`)
  }
  throw new Error('TMDb request failed after retries')
}

async function discoverMovies(options: CliOptions): Promise<DiscoverMovie[]> {
  const movies: DiscoverMovie[] = []
  const seen = new Set<number>()
  let page = 1
  const sortBy = options.sort === 'top_rated' ? 'vote_average.desc' : 'popularity.desc'
  const minimumVotes = options.sort === 'top_rated' ? 100 : 20

  while (movies.length < options.count) {
    const query = new URLSearchParams({
      include_adult: 'false',
      include_video: 'false',
      language: options.language,
      page: String(page),
      sort_by: sortBy,
      'vote_count.gte': String(minimumVotes),
    })
    const data = await tmdbGet<{ total_pages: number; results: DiscoverMovie[] }>(
      `/discover/movie?${query.toString()}`,
    )
    for (const movie of data.results) {
      if (!movie.id || !movie.title || !movie.release_date || !movie.poster_path || seen.has(movie.id)) continue
      movies.push(movie)
      seen.add(movie.id)
      if (movies.length >= options.count) break
    }
    console.log(`Discovery page ${page}: collected ${movies.length}/${options.count}`)
    if (page >= data.total_pages || data.results.length === 0) break
    page += 1
  }
  return movies
}

async function fetchDetails(movies: DiscoverMovie[], language: string): Promise<TmdbMovieDetails[]> {
  const details = new Array<TmdbMovieDetails>(movies.length)
  let nextIndex = 0
  const workers = Array.from({ length: Math.min(FETCH_CONCURRENCY, movies.length) }, async () => {
    while (true) {
      const index = nextIndex++
      if (index >= movies.length) return
      const query = new URLSearchParams({ append_to_response: 'credits,videos', language })
      details[index] = await tmdbGet<TmdbMovieDetails>(`/movie/${movies[index].id}?${query.toString()}`)
      if ((index + 1) % 50 === 0 || index + 1 === movies.length) {
        console.log(`Fetched details ${index + 1}/${movies.length}`)
      }
    }
  })
  await Promise.all(workers)
  return details
}

function toMovieExport(details: TmdbMovieDetails): MovieExport {
  const posterSource = details.poster_path ? `${TMDB_IMAGE_BASE}/w500${details.poster_path}` : ''
  const trailer = details.videos?.results?.find(
    (video) => video.site === 'YouTube' && video.type === 'Trailer' && video.official,
  )

  return {
    tmdbId: details.id,
    movie: {
      title: details.title,
      description: details.overview ?? '',
      releaseYear: details.release_date,
      trailerSource: trailer ? `https://www.youtube.com/embed/${trailer.key}` : '',
      trailerTranscript: null,
      posterSource,
      backdropSource: details.backdrop_path ? `${TMDB_IMAGE_BASE}/w1280${details.backdrop_path}` : posterSource,
      voteAvg: details.vote_average ?? 0,
      voteCount: details.vote_count ?? 0,
      genres: (details.genres ?? []).map(({ name }) => ({ name })),
      casts: (details.credits?.cast ?? []).slice(0, MAX_CAST_PER_MOVIE).map((person) => ({
        name: person.name,
        profilePath: person.profile_path ? `${TMDB_IMAGE_BASE}/w185${person.profile_path}` : '',
      })),
    },
  }
}

async function main() {
  const options = parseOptions(process.argv.slice(2))
  if (!process.env.TMDB_ACCESS_TOKEN) throw new Error('Set TMDB_ACCESS_TOKEN in backend/.env first')

  console.log(`Exporting ${options.count} TMDb movies (sort=${options.sort}, language=${options.language})`)
  const discovered = await discoverMovies(options)
  if (discovered.length < options.count) {
    console.warn(`TMDb returned only ${discovered.length} eligible movies for this query.`)
  }
  const details = await fetchDetails(discovered, options.language)
  const records = details.map(toMovieExport)
  const outputPath = path.resolve(process.cwd(), options.output)
  await mkdir(path.dirname(outputPath), { recursive: true })
  await writeFile(
    outputPath,
    `${JSON.stringify({ source: 'TMDb', fetchedAt: new Date().toISOString(), records }, null, 2)}\n`,
    'utf8',
  )
  console.log(`Exported ${records.length} records to ${outputPath}`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
