import { Link } from '@tanstack/react-router';

export function NotFoundPage() {
  return (
    <section aria-labelledby="not-found-title" className="space-y-4">
      <h1 id="not-found-title" className="text-2xl font-semibold">
        Page not found
      </h1>
      <Link to="/" className="underline underline-offset-4">
        Back to the start page
      </Link>
    </section>
  );
}
