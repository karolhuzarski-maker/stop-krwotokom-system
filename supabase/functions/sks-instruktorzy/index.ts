import { createInstructorHandler } from './handler.mjs';

Deno.serve(createInstructorHandler({ env: (name: string) => Deno.env.get(name) }));
