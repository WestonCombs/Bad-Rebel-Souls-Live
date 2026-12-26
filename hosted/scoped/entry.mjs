import postgres from 'postgres';
import {createScopedWorker} from './adapter.mjs';

// Hyperdrive supplies a short-lived connection string for the restricted database role.
// A client is created per request, with one database connection at most.
export default createScopedWorker({
  open: connectionString => postgres(connectionString, {max: 1, connect_timeout: 5, fetch_types: false})
});
