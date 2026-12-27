import { createProofHandler } from './handler.mjs';
Deno.serve(createProofHandler({env:(name: string) => Deno.env.get(name)}));
