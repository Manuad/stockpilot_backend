export default {
  databaseUrl: process.env['DATABASE_URL'],
  dir: 'migrations',
  direction: 'up',
  count: Infinity,
  verbose: true,
  decamelize: true,
};
