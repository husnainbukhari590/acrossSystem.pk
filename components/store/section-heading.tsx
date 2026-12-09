import Link from "next/link";

export function SectionHeading({ title, href, linkLabel = "View all" }: { title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="mb-6 flex items-end justify-between gap-4 border-b border-hairline pb-3">
      <h2 className="text-xl font-bold uppercase tracking-wide sm:text-2xl">{title}</h2>
      {href && (
        <Link href={href} className="text-sm font-medium underline-offset-4 hover:underline">
          {linkLabel} →
        </Link>
      )}
    </div>
  );
}
