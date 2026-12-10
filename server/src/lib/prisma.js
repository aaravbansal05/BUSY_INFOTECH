const { PrismaClient } = require('@prisma/client');

// A single shared client for the whole process, so we don't open a new
// connection pool per module.
const prisma = new PrismaClient();

module.exports = prisma;
