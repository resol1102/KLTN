import 'dotenv/config'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { AppDataSource } from '../src/data-source'
import { Cast } from '../src/models/cast.model'
import { Genre } from '../src/models/genre.model'
import { Movie } from '../src/models/movie.model'

type MovieExport = {
  tmdbId: number
  movie: {
    title: string
    description: string
    releaseYear: string
    trailerSource: string
    posterSource: string
    backdropSource: string
    voteAvg: number
    voteCount: number
    genres: { name: string }[]
    casts: { name: string; profilePath: string }[]
  }
}

type ExportFile = { records: MovieExport[] }

function getInputPath(args: string[]): string {
  const inputArg = args.find((arg) => arg.startsWith('--in='))
  const inputPath = inputArg?.slice('--in='.length) ?? 'data/tmdb-movies.json'
  if (args.some((arg) => !arg.startsWith('--in='))) {
    throw new Error('Only --in=<path> is supported')
  }
  return path.resolve(process.cwd(), inputPath)
}

async function main() {
  const inputPath = getInputPath(process.argv.slice(2))
  const parsed = JSON.parse(await readFile(inputPath, 'utf8')) as ExportFile
  if (!Array.isArray(parsed.records) || parsed.records.length === 0) {
    throw new Error(`No movie records found in ${inputPath}`)
  }
  if (parsed.records.length > 2000) throw new Error('Import is limited to 2,000 movies per run')

  await AppDataSource.initialize()
  try {
    await AppDataSource.transaction(async (manager) => {
      const movies = manager.getRepository(Movie)
      const genres = manager.getRepository(Genre)
      const casts = manager.getRepository(Cast)
      let inserted = 0
      let updated = 0

      for (const [index, record] of parsed.records.entries()) {
        const data = record.movie
        if (!record.tmdbId || !data.title || !/^\d{4}-\d{2}-\d{2}$/.test(data.releaseYear)) {
          throw new Error(`Invalid movie export at record ${index + 1}`)
        }

        const genreEntities = await Promise.all(
          data.genres.map(async ({ name }) => {
            const existing = await genres
              .createQueryBuilder('genre')
              .where('LOWER(genre.name) = LOWER(:name)', { name })
              .getOne()
            return existing ?? genres.save(new Genre(name))
          }),
        )
        const castEntities = await Promise.all(
          data.casts.map(async ({ name, profilePath }) => {
            const existing = await casts
              .createQueryBuilder('cast')
              .where('LOWER(cast.name) = LOWER(:name)', { name })
              .getOne()
            if (existing) {
              existing.updateCast(name, profilePath)
              return casts.save(existing)
            }
            return casts.save(new Cast(name, profilePath))
          }),
        )

        let movie = await movies
          .createQueryBuilder('movie')
          .leftJoinAndSelect('movie.genres', 'genre')
          .leftJoinAndSelect('movie.casts', 'cast')
          .where('LOWER(movie.title) = LOWER(:title)', { title: data.title })
          .andWhere('movie.releaseYear = :releaseYear', { releaseYear: data.releaseYear })
          .getOne()

        const exists = Boolean(movie)
        if (movie) {
          movie.updateMovie(
            data.title,
            data.description,
            data.releaseYear,
            data.trailerSource,
            data.posterSource,
            data.backdropSource,
            data.voteAvg,
            data.voteCount,
            genreEntities,
            castEntities,
          )
        } else {
          movie = new Movie(
            data.title,
            data.description,
            data.releaseYear,
            data.trailerSource,
            data.posterSource,
            data.backdropSource,
            data.voteAvg,
            data.voteCount,
            genreEntities,
            castEntities,
          )
        }
        await movies.save(movie)
        if (exists) updated += 1
        else inserted += 1
        if ((index + 1) % 25 === 0 || index + 1 === parsed.records.length) {
          console.log(`Processed ${index + 1}/${parsed.records.length} (new=${inserted}, updated=${updated})`)
        }
      }
      console.log(`Import complete. New: ${inserted}; updated: ${updated}.`)
    })
  } finally {
    await AppDataSource.destroy()
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
