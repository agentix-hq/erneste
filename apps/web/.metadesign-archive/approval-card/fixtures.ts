import type { Approval } from '../../../lib/api';

export const APPROVAL_FIXTURE: Approval = {
  id: 'apr_proposal_1',
  toolName: 'github.create_pull_request',
  argsJson: JSON.stringify(
    {
      repo: 'erneste/core',
      base: 'main',
      head: 'feat/metadesign',
      title: 'feat: bootstrap /metadesign and UI proposals',
      draft: false,
    },
    null,
    2,
  ),
  status: 'pending',
  expiresAt: new Date(Date.now() + 4 * 60 * 1000 + 35 * 1000).toISOString(),
};
