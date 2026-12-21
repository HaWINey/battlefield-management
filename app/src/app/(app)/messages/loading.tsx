/** L4-06 : squelette de la liste pendant le chargement de la boîte. */
export default function ChargementMessages() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Chargement des messages">
      <div className="h-8 w-48 animate-pulse rounded-md bg-muted" />
      <div className="h-9 w-full max-w-md animate-pulse rounded-md bg-muted" />
      <ul className="space-y-2 lg:max-w-[380px]">
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} className="space-y-2 rounded-lg border p-3">
            <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
            <div className="h-3 w-full animate-pulse rounded bg-muted" />
          </li>
        ))}
      </ul>
    </div>
  );
}
