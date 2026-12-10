import { AlertTriangle, FileText } from "lucide-react";
import { createAuthClient, getCurrentProfile } from "@/lib/supabase/auth";
import { formatDate } from "@/lib/utils";
import { upsertContentAction } from "../actions";

export const metadata = { title: "Content pages" };

type SearchParams = Promise<{ slug?: string; saved?: string; error?: string }>;

type ContentPage = {
  id: string;
  slug: string;
  title: string;
  body_markdown: string;
  status: string;
  seo_title: string | null;
  seo_description: string | null;
  updated_at: string;
};

export default async function AdminContentPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const context = await getCurrentProfile();
  const supabase = await createAuthClient();
  if (!context || !supabase) return null;

  const { data } = await supabase
    .from("content_pages")
    .select("id, slug, title, body_markdown, status, seo_title, seo_description, updated_at")
    .order("updated_at", { ascending: false });

  const pages = (data ?? []) as ContentPage[];
  const selected = params.slug ? pages.find((page) => page.slug === params.slug) : null;
  const canEdit = context.isSuperAdmin;

  return (
    <div>
      <div>
        <p className="eyebrow text-[#8b631f]">Editorial</p>
        <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.2rem)] leading-none text-[#061322]">
          Content Pages
        </h1>
        <p className="mt-2 text-sm text-[#6c6253]">
          Long-form store content stored in Supabase. Policy pages are currently served from
          reviewed application copy; this area is for additional editorial pages.
        </p>
      </div>

      {params.saved && (
        <p className="mt-4 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          Content page saved.
        </p>
      )}
      {params.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          {params.error === "invalid_slug"
            ? "Use a lowercase slug with words separated by hyphens."
            : "The content page could not be saved."}
        </p>
      )}

      {!canEdit && (
        <p className="mt-4 flex items-start gap-2 rounded-lg border border-[#b98b43]/35 bg-[#f7ecd5] p-3.5 text-[0.72rem] leading-5 text-[#6b5f4c]">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[#8b631f]" />
          Content editing requires an administrator role.
        </p>
      )}

      <div className="mt-5 grid gap-5 xl:grid-cols-[1fr_340px]">
        <form action={upsertContentAction} className="space-y-4 rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
          <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
            <FileText size={19} className="text-[#8b631f]" /> {selected ? "Edit page" : "New page"}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="content-slug" className="field-label">Slug</label>
              <input id="content-slug" name="slug" defaultValue={selected?.slug || ""} placeholder="our-story" className="field" required disabled={!canEdit} />
            </div>
            <div>
              <label htmlFor="content-status" className="field-label">Status</label>
              <select id="content-status" name="status" defaultValue={selected?.status || "draft"} className="field" disabled={!canEdit}>
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="content-title" className="field-label">Title</label>
              <input id="content-title" name="title" defaultValue={selected?.title || ""} className="field" required disabled={!canEdit} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="content-body" className="field-label">Body (Markdown)</label>
              <textarea id="content-body" name="bodyMarkdown" rows={14} defaultValue={selected?.body_markdown || ""} className="field resize-y font-mono !text-[0.75rem]" disabled={!canEdit} />
            </div>
            <div>
              <label htmlFor="content-seo-title" className="field-label">SEO title</label>
              <input id="content-seo-title" name="seoTitle" defaultValue={selected?.seo_title || ""} className="field" disabled={!canEdit} />
            </div>
            <div>
              <label htmlFor="content-seo-description" className="field-label">SEO description</label>
              <input id="content-seo-description" name="seoDescription" defaultValue={selected?.seo_description || ""} className="field" disabled={!canEdit} />
            </div>
          </div>
          {canEdit && <button type="submit" className="btn-gold">Save page</button>}
        </form>

        <aside className="h-fit rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
          <h2 className="font-display text-xl text-[#061322]">Pages</h2>
          {pages.length === 0 ? (
            <p className="mt-2 text-[0.72rem] leading-5 text-[#6b5f4c]">
              No content pages yet. Create one with the editor.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-[#b98b43]/18">
              {pages.map((page) => (
                <li key={page.id}>
                  <a
                    href={`/admin/content?slug=${encodeURIComponent(page.slug)}`}
                    className={`block py-2.5 text-[0.75rem] transition hover:text-[#8b631f] ${
                      selected?.slug === page.slug ? "font-semibold text-[#061322]" : "text-[#5c5548]"
                    }`}
                  >
                    {page.title}
                    <span className="mt-0.5 block text-[0.62rem] text-[#857b6a]">
                      /{page.slug} · {page.status} · {formatDate(page.updated_at)}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
