import type { Pool } from 'pg';

export interface ExportThought {
  id: string;
  raw_text: string;
  category: string | null;
  status: string;
  ai_confidence_score: number | null;
  transcription_source: string;
  created_at: string;
  updated_at: string;
  action_items: ExportActionItem[];
}

export interface ExportActionItem {
  id: string;
  task: string;
  priority: string;
  due_date: string | null;
  completed: boolean;
  completed_at: string | null;
  created_at: string;
}

export interface UserExportData {
  exported_at: string;
  user: {
    id: string;
    email: string;
    display_name: string;
    tier: string;
    created_at: string;
  };
  thoughts: ExportThought[];
  summary: {
    total_thoughts: number;
    total_action_items: number;
    categories: Record<string, number>;
  };
}

export async function buildUserExport(db: Pool, userId: string): Promise<UserExportData> {
  const [userRow, thoughtRows] = await Promise.all([
    db.query(
      `SELECT id, email, display_name, tier, created_at
       FROM users WHERE id = $1 AND deleted_at IS NULL`,
      [userId],
    ),
    db.query(
      `SELECT
         t.id, t.raw_text, t.category, t.status,
         t.ai_confidence_score, t.transcription_source,
         t.created_at, t.updated_at,
         COALESCE(
           json_agg(
             json_build_object(
               'id', ai.id,
               'task', ai.task,
               'priority', ai.priority,
               'due_date', ai.due_date,
               'completed', ai.completed,
               'completed_at', ai.completed_at,
               'created_at', ai.created_at
             ) ORDER BY ai.created_at
           ) FILTER (WHERE ai.id IS NOT NULL),
           '[]'::json
         ) AS action_items
       FROM thoughts t
       LEFT JOIN action_items ai
         ON ai.thought_id = t.id AND ai.deleted_at IS NULL
       WHERE t.user_id = $1 AND t.deleted_at IS NULL
       GROUP BY t.id
       ORDER BY t.created_at DESC`,
      [userId],
    ),
  ]);

  const user = userRow.rows[0];
  const thoughts: ExportThought[] = thoughtRows.rows.map((r) => ({
    id: r.id,
    raw_text: r.raw_text,
    category: r.category ?? null,
    status: r.status,
    ai_confidence_score: r.ai_confidence_score ?? null,
    transcription_source: r.transcription_source,
    created_at: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    updated_at: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
    action_items: Array.isArray(r.action_items)
      ? r.action_items.map((ai: ExportActionItem) => ({
          id: ai.id,
          task: ai.task,
          priority: ai.priority,
          due_date: ai.due_date ?? null,
          completed: ai.completed,
          completed_at: ai.completed_at ?? null,
          created_at: ai.created_at,
        }))
      : [],
  }));

  const categories: Record<string, number> = {};
  for (const t of thoughts) {
    const cat = t.category ?? 'uncategorized';
    categories[cat] = (categories[cat] ?? 0) + 1;
  }

  return {
    exported_at: new Date().toISOString(),
    user: {
      id: user.id,
      email: user.email,
      display_name: user.display_name,
      tier: user.tier,
      created_at: user.created_at instanceof Date ? user.created_at.toISOString() : String(user.created_at),
    },
    thoughts,
    summary: {
      total_thoughts: thoughts.length,
      total_action_items: thoughts.reduce((s, t) => s + t.action_items.length, 0),
      categories,
    },
  };
}

/** Convert export data to CSV with two sheets: thoughts + action_items. */
export function toCSV(data: UserExportData): string {
  const escape = (v: unknown): string => {
    const s = v == null ? '' : String(v);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const thoughtCols = [
    'id', 'raw_text', 'category', 'status',
    'ai_confidence_score', 'transcription_source', 'created_at', 'updated_at',
  ] as const;

  const actionCols = [
    'thought_id', 'id', 'task', 'priority', 'due_date',
    'completed', 'completed_at', 'created_at',
  ] as const;

  const thoughtLines: string[] = [thoughtCols.join(',')];
  const actionLines: string[] = [actionCols.join(',')];

  for (const t of data.thoughts) {
    thoughtLines.push(
      thoughtCols.map((c) => escape(t[c as keyof ExportThought])).join(','),
    );
    for (const ai of t.action_items) {
      actionLines.push(
        [t.id, ai.id, ai.task, ai.priority, ai.due_date, ai.completed, ai.completed_at, ai.created_at]
          .map(escape)
          .join(','),
      );
    }
  }

  return [
    '# ThoughtFlow Export',
    `# Exported at: ${data.exported_at}`,
    `# User: ${data.user.email}`,
    '',
    '## Thoughts',
    ...thoughtLines,
    '',
    '## Action Items',
    ...actionLines,
  ].join('\n');
}
