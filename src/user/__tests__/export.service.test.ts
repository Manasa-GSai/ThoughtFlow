import { toCSV } from '../export.service';
import type { UserExportData } from '../export.service';

const BASE: UserExportData = {
  exported_at: '2026-08-28T00:00:00.000Z',
  user: {
    id: 'user-1',
    email: 'test@example.com',
    display_name: 'Test User',
    tier: 'free',
    created_at: '2026-01-01T00:00:00.000Z',
  },
  thoughts: [
    {
      id: 'thought-1',
      raw_text: 'Buy milk, call dentist',
      category: 'personal',
      status: 'categorized',
      ai_confidence_score: 0.95,
      transcription_source: 'text',
      created_at: '2026-08-28T10:00:00.000Z',
      updated_at: '2026-08-28T10:01:00.000Z',
      action_items: [
        {
          id: 'ai-1',
          task: 'Buy milk',
          priority: 'medium',
          due_date: null,
          completed: false,
          completed_at: null,
          created_at: '2026-08-28T10:01:00.000Z',
        },
      ],
    },
    {
      id: 'thought-2',
      raw_text: 'Finish the report',
      category: null,
      status: 'pending',
      ai_confidence_score: null,
      transcription_source: 'voice',
      created_at: '2026-08-28T11:00:00.000Z',
      updated_at: '2026-08-28T11:00:00.000Z',
      action_items: [],
    },
  ],
  summary: {
    total_thoughts: 2,
    total_action_items: 1,
    categories: { personal: 1, uncategorized: 1 },
  },
};

describe('toCSV', () => {
  it('includes CSV header comment lines', () => {
    const csv = toCSV(BASE);
    expect(csv).toContain('# ThoughtFlow Export');
    expect(csv).toContain('test@example.com');
    expect(csv).toContain('## Thoughts');
    expect(csv).toContain('## Action Items');
  });

  it('includes column headers for thoughts', () => {
    const csv = toCSV(BASE);
    expect(csv).toContain('id,raw_text,category,status');
  });

  it('includes column headers for action items', () => {
    const csv = toCSV(BASE);
    expect(csv).toContain('thought_id,id,task,priority');
  });

  it('renders thought rows correctly', () => {
    const csv = toCSV(BASE);
    expect(csv).toContain('thought-1');
    // The text with a comma should appear quoted in the CSV
    expect(csv).toContain('"Buy milk, call dentist"');
    expect(csv).toContain('personal');
  });

  it('renders null category as empty string', () => {
    const csv = toCSV(BASE);
    const lines = csv.split('\n');
    const thought2Line = lines.find((l) => l.startsWith('thought-2'));
    expect(thought2Line).toBeDefined();
    // category column should be empty
    expect(thought2Line).toContain('thought-2,');
  });

  it('renders action item rows with thought_id reference', () => {
    const csv = toCSV(BASE);
    expect(csv).toContain('thought-1,ai-1,Buy milk');
  });

  it('escapes commas in text fields', () => {
    const csv = toCSV(BASE);
    // "Buy milk, call dentist" has a comma, so it should be quoted
    expect(csv).toContain('"Buy milk, call dentist"');
  });

  it('produces valid CSV with no unmatched quotes', () => {
    const csv = toCSV(BASE);
    const doubleQuotes = (csv.match(/"/g) ?? []).length;
    expect(doubleQuotes % 2).toBe(0);
  });

  it('handles export with no thoughts', () => {
    const empty: UserExportData = { ...BASE, thoughts: [], summary: { ...BASE.summary, total_thoughts: 0, total_action_items: 0 } };
    const csv = toCSV(empty);
    expect(csv).toContain('## Thoughts');
    expect(csv).toContain('## Action Items');
  });
});
