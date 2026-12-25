import { forwardAuth } from '../_handler';

export function POST(request: Request): Promise<Response> {
  return forwardAuth(request, 'register');
}
