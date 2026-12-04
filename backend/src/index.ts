import cors from 'cors'
import 'reflect-metadata'
import express from 'express'
import { AppDataSource } from './data-source'
import cookieParser from 'cookie-parser'
import movieRouter from './routes/movie.route'
import blogRouter from './routes/blog.route'
import reportRouter from './routes/report.route'
import genreRouter from './routes/genre.route'
import tagRouter from './routes/tag.route'
import commentRouter from './routes/comment.route'
import likeInteractionRouter from './routes/interaction.router'
import notificationRouter from './routes/notification.route'
import registeredUserRouter from './routes/registeredUser.route'
import searchRouter from './routes/search.route'
import dotenv from 'dotenv'
import profileRouter from './routes/profile.route'
import watchlistRouter from './routes/watchlist.route'
import followRouter from './routes/followInteraction.route'
import rateRouter from './routes/rate.route'
import castRouter from './routes/cast.route'
import adminRouter from './routes/admin.route'
import trendingRouter, { trendingJobRouter } from './routes/trending.route'
import aiSearchRouter, { aiSearchJobRouter } from './routes/aiSearch.route'
import { authenticateToken } from './middlewares/auth.middleware'
dotenv.config()

const app = express()
app.set('trust proxy', 1)

const defaultAllowedOrigins = [
  'http://localhost:5173',
  'https://hdmovie-oose.netlify.app',
  'https://hdmovie-kltn.netlify.app',
  'http://hdmovie-kltn',
  'https://hdmovie-kltn',
]
const envOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)
const allowedOrigins = Array.from(new Set([...defaultAllowedOrigins, ...envOrigins]))

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
    exposedHeaders: ['x-access-token'],
  }),
)
app.use(express.json())
app.use(cookieParser())
const port = process.env.PORT || 3001

// API routes
app.use('/api/movies', movieRouter)
app.use('/api/blogs', blogRouter)
app.use('/api/reports', reportRouter)
app.use('/api/comments', commentRouter)
app.use('/api/registeredusers', registeredUserRouter)
app.use('/api/search', searchRouter)
app.use('/api/genres', genreRouter)
app.use('/api/tags', tagRouter)
app.use('/api/comments', commentRouter)
app.use('/api/like', likeInteractionRouter)
app.use('/api/notifications', notificationRouter)
app.use('/api/registeredUser', registeredUserRouter)
app.use('/api/profiles', authenticateToken, profileRouter)
app.use('/api/watchlists', watchlistRouter)
app.use('/api/follow', followRouter)
app.use('/api/rates', rateRouter)
app.use('/api/casts', castRouter)
app.use('/api/admin', adminRouter)
app.use('/api/trending', trendingRouter)
app.use('/api/internal/trending', trendingJobRouter)
app.use('/api/ai-search', aiSearchRouter)
app.use('/api/internal/ai-search', aiSearchJobRouter)
app.get('/', (req, res) => {
  res.send('HDmoVie API is running')
})

AppDataSource.initialize()
  .then(() => {
    console.log('Database connected')
    app.listen(port, () => {
      console.log(`Server running on http://localhost:${port}`)
    })
  })
  .catch((error) => console.log('Error connecting to database:', error))
