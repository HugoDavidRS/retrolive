import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { NewBoard } from '../../shared/protocol.js';
import { requireUser } from '../auth/routes.js';
import type { Hub } from '../realtime/hub.js';
import type { BoardService } from './service.js';

const BoardParams = z.object({ id: z.string().min(1).max(64) });
const JoinBody = z.object({ code: z.string().trim().min(1).max(64) });

export async function boardRoutes(app: FastifyInstance, opts: { boards: BoardService; hub: Hub }) {
  const { boards, hub } = opts;

  app.get('/api/boards', async (req) => boards.list(requireUser(req)));

  app.post('/api/boards', async (req, reply) => {
    const board = boards.create(requireUser(req), NewBoard.parse(req.body));
    return reply.code(201).send({ id: board.id, inviteCode: board.inviteCode });
  });

  app.post('/api/boards/join', async (req) => {
    const user = requireUser(req);
    const board = boards.join(user, JoinBody.parse(req.body).code);
    hub.membersChanged(board.id);
    return { id: board.id };
  });

  app.get('/api/boards/:id', async (req) => {
    const user = requireUser(req);
    const { id } = BoardParams.parse(req.params);
    return boards.snapshot(id, user.id, hub.onlineUsers(id));
  });

  app.get('/api/boards/:id/export.md', async (req, reply) => {
    const user = requireUser(req);
    const { id } = BoardParams.parse(req.params);
    const md = boards.exportMarkdown(id, user.id);
    return reply
      .type('text/markdown; charset=utf-8')
      .header('content-disposition', `attachment; filename="retro-${id}.md"`)
      .send(md);
  });
}
