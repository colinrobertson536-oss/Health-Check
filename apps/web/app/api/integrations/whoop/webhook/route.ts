import { POST as handleWebhook } from '../../webhook/[provider]/route';

export function POST(request: Request) {
  return handleWebhook(request, { params: Promise.resolve({ provider: 'whoop' }) });
}
