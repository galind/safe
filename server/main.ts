import { createApp } from './app.ts'

function start() {
  const port = Number(process.env.PORT || 3000)
  const host = process.env.HOST || '127.0.0.1'
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid port.')

  process.umask(0o077)
  const { app, close } = createApp(process.env.DATA_DIR || './data', process.env.APP_ORIGIN)
  const server = app.listen(port, host, (error) => {
    if (error) {
      console.error('Safe could not listen. Check HOST and PORT.')
      close()
      process.exitCode = 1
      return
    }
    const address = server.address()
    if (port === 0 && address && typeof address !== 'string' && address.address === '127.0.0.1') {
      console.log(`Safe is ready at http://127.0.0.1:${address.port}`)
    } else {
      console.log('Safe is ready.')
    }
  })

  function stop() {
    server.close(() => close())
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}

try {
  start()
} catch {
  console.error('Safe could not start. Check PORT, APP_ORIGIN and the data directory.')
  process.exitCode = 1
}
