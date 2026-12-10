require('dotenv').config();

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is not set; refusing to start.');
  process.exit(1);
}

const app = require('./app');
const prisma = require('./lib/prisma');

const PORT = process.env.PORT || 5001;

const server = app.listen(PORT, () => {
  console.log(`API listening on port ${PORT}`);
});

async function shutdown() {
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
