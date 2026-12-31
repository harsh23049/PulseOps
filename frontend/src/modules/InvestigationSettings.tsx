export type Config = {
  dailyLimit: number;
  dailyTokens?: number;
  intervalMinutes: number;
  severities: string[];
  review: boolean;
};
export function InvestigationSettings({
  config: c,
  save,
}: {
  config: Config;
  save: (data: object) => void;
}) {
  return (
    <details>
      <summary>Workspace investigation settings</summary>
      <form
        className="flex flex-wrap items-center gap-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          save({
            dailyLimit: Number(data.get('limit')),
            dailyTokens: Number(data.get('tokens')),
            intervalMinutes: Number(data.get('interval')),
            severities: data.getAll('severity'),
            review: data.has('review'),
          });
        }}
      >
        <label>
          Rolling 24h token budget{' '}
          <input
            className="field"
            type="number"
            name="tokens"
            min={36096}
            max={5000000}
            defaultValue={c.dailyTokens ?? 500000}
          />
        </label>
        <span>Automatic runs</span>
        {['CRITICAL', 'WARNING', 'INFO'].map((s) => (
          <label key={s}>
            <input
              type="checkbox"
              name="severity"
              value={s}
              defaultChecked={c.severities.includes(s)}
            />{' '}
            {s}
          </label>
        ))}
        <label>
          Daily limit{' '}
          <input
            name="limit"
            className="w-16"
            type="number"
            defaultValue={c.dailyLimit}
            min={1}
            max={50}
          />
        </label>
        <label>
          Minutes between automatic runs{' '}
          <input
            name="interval"
            type="number"
            defaultValue={c.intervalMinutes}
            min={15}
            max={1440}
          />
        </label>
        <label>
          <input type="checkbox" name="review" defaultChecked={c.review} /> Request human review
        </label>
        <button className="secondary">Save settings</button>
      </form>
    </details>
  );
}
