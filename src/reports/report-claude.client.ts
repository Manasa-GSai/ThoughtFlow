export interface WeeklyReportStats {
  totalThoughts: number;
  categoryDistribution: Record<string, number>;
  actionItemsCreated: number;
  actionItemsCompleted: number;
  completionRate: number;
  mostProductiveDay: string | null;
}

export interface ReportClaudeClient {
  generateInsight(stats: WeeklyReportStats): Promise<string>;
}

/**
 * Constructs the Claude Haiku prompt for weekly insight generation.
 * Exported for unit testing — prompt construction is business-critical logic.
 */
export function buildInsightPrompt(stats: WeeklyReportStats): string {
  const categoryLines = Object.entries(stats.categoryDistribution)
    .sort(([, a], [, b]) => b - a)
    .map(([cat, count]) => `  - ${cat}: ${count} thought(s)`)
    .join("\n");

  return `Analyze this user's weekly thought patterns and provide 2-3 sentences of insight.

Weekly stats:
- Total thoughts captured: ${stats.totalThoughts}
- Category breakdown:\n${categoryLines}
- Action items created: ${stats.actionItemsCreated}
- Action items completed: ${stats.actionItemsCompleted}
- Completion rate: ${stats.completionRate}%
- Most productive day: ${stats.mostProductiveDay ?? "N/A"}

Write a concise, encouraging insight (2-3 sentences) about the user's patterns. Focus on what stands out — e.g. dominant categories, completion rate trends, or productivity patterns. Do not include raw numbers already listed above.`;
}

export const createReportClaudeClient = (apiKey?: string): ReportClaudeClient => {
  const key = apiKey || process.env.ANTHROPIC_API_KEY;
  if (!key) {
    throw new Error("ANTHROPIC_API_KEY is required for ReportClaudeClient");
  }

  const baseUrl = process.env.CLAUDE_API_URL || "https://api.anthropic.com/v1/messages";

  return {
    async generateInsight(stats: WeeklyReportStats): Promise<string> {
      const userPrompt = buildInsightPrompt(stats);

      const response = await fetch(baseUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          // Haiku is the cost-optimised model; max_tokens capped at 200 per AC-8
          model: "claude-3-haiku-20240307",
          max_tokens: 200,
          system: "You are a productivity coach providing brief, encouraging weekly insights.",
          messages: [{ role: "user", content: userPrompt }],
        }),
      });

      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(`Claude API error ${response.status}: ${errorBody}`);
      }

      const data = (await response.json()) as {
        content?: Array<{ text?: string }>;
      };
      const content = data.content?.[0]?.text;

      if (!content) {
        throw new Error("Empty response from Claude API");
      }

      return content.trim();
    },
  };
};
