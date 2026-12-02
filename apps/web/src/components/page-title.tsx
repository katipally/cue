export function PageTitle({ title, description }: { title: string; description: string }) {
  return (
    <section className="mx-auto flex w-full max-w-7xl flex-col gap-fluid-2 px-fluid-6 py-fluid-10">
      <h1 className="font-display text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="max-w-prose text-muted-foreground">{description}</p>
    </section>
  )
}
