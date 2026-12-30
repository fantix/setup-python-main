import {runPost} from './post.js';

// Exits at once when done, so open handles left by the cache client do not
// keep the job waiting, as in setup-python. A failure has set exitCode.
runPost().then(() => process.exit());
