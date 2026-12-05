import { redirect } from 'next/navigation';

export default async function ProjectPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ stage?: string }>;
}) {
  const { id } = await params;
  const { stage } = await searchParams;
  const project = `/projects/${encodeURIComponent(id)}`;
  if (stage || !process.env.NEXT_PUBLIC_DIDRAH_API_URL?.trim()) {
    redirect(`${project}/legacy${stage ? `?stage=${encodeURIComponent(stage)}` : ''}`);
  }
  redirect(`${project}/desk`);
}
