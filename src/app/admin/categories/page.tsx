import { FolderTree, Plus, Save, Trash2 } from "lucide-react";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { createAuthClient, getCurrentProfile } from "@/lib/supabase/auth";
import { formatDate } from "@/lib/utils";
import {
  createCategoryAction,
  deleteCategoryAction,
  updateCategoryAction,
} from "../actions";

export const metadata = { title: "Categories" };

type SearchParams = Promise<{ saved?: string; error?: string }>;

type Category = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  active: boolean;
  sort_order: number;
  updated_at: string;
};

const errorMessages: Record<string, string> = {
  invalid_category: "Enter a category name and a valid slug (lowercase letters, numbers and hyphens).",
  slug_taken: "That slug is already used by another category.",
  create_failed: "The category could not be created.",
  update_failed: "The category could not be updated.",
  delete_failed: "The category could not be deleted.",
  missing_category: "Choose a category to delete.",
};

export default async function AdminCategoriesPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const [supabase, context] = await Promise.all([createAuthClient(), getCurrentProfile()]);
  if (!supabase || !context) return null;

  const [{ data: categoryData }, { data: productRows }] = await Promise.all([
    supabase
      .from("categories")
      .select("id, name, slug, description, active, sort_order, updated_at")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase.from("products").select("category_id").limit(2000),
  ]);

  const counts = new Map<string, number>();
  for (const row of productRows ?? []) {
    if (row.category_id) counts.set(row.category_id, (counts.get(row.category_id) ?? 0) + 1);
  }
  const categories = (categoryData ?? []) as Category[];

  return (
    <div>
      <div>
        <p className="eyebrow text-[#8b631f]">Catalogue</p>
        <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.2rem)] leading-none text-[#061322]">
          Categories
        </h1>
        <p className="mt-2 text-sm text-[#6c6253]">
          Group products for the storefront. A category can be deactivated without losing its
          product history.
        </p>
      </div>

      {params.saved && (
        <p className="mt-4 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          Category updated.
        </p>
      )}
      {params.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          {errorMessages[params.error] || "The category change could not be saved."}
        </p>
      )}

      <form action={createCategoryAction} className="mt-5 rounded-xl border border-[#c99a42]/30 bg-[#f7ecd5] p-5">
        <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
          <Plus size={18} className="text-[#8b631f]" /> Add a category
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="new-category-name" className="field-label">Name</label>
            <input id="new-category-name" name="name" required className="field !min-h-[42px]" placeholder="Incense sticks" />
          </div>
          <div>
            <label htmlFor="new-category-slug" className="field-label">Slug (optional)</label>
            <input id="new-category-slug" name="slug" className="field !min-h-[42px]" placeholder="incense-sticks" />
          </div>
          <div>
            <label htmlFor="new-category-sort" className="field-label">Sort order</label>
            <input id="new-category-sort" name="sortOrder" type="number" defaultValue={0} className="field !min-h-[42px]" />
          </div>
          <label className="flex items-center gap-2 self-end pb-2 text-[0.75rem] text-[#5c5548]">
            <input type="checkbox" name="active" defaultChecked className="h-4 w-4 accent-[#8b631f]" />
            Active
          </label>
          <div className="sm:col-span-2 lg:col-span-3">
            <label htmlFor="new-category-description" className="field-label">Description (optional)</label>
            <input id="new-category-description" name="description" className="field !min-h-[42px]" />
          </div>
          <div className="flex items-end">
            <button type="submit" className="btn-gold w-full">Create category</button>
          </div>
        </div>
      </form>

      {categories.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-[#c99a42]/40 bg-[#fff9ec] p-8 text-center">
          <FolderTree size={28} className="mx-auto text-[#9b7a3f]" />
          <p className="mt-3 font-display text-2xl text-[#061322]">No categories yet</p>
          <p className="mt-1 text-sm text-[#5c5548]">Create a category above, then assign products to it.</p>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {categories.map((category) => (
            <section key={category.id} className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#061322]">{category.name}</p>
                  <p className="text-[0.68rem] text-[#7b745f]">
                    /{category.slug} · {counts.get(category.id) ?? 0} product
                    {(counts.get(category.id) ?? 0) === 1 ? "" : "s"} · updated{" "}
                    {formatDate(category.updated_at)}
                  </p>
                </div>
                <span className={`badge ${category.active ? "badge-success" : "badge-danger"}`}>
                  {category.active ? "Active" : "Inactive"}
                </span>
              </div>

              <form action={updateCategoryAction} className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                <input type="hidden" name="id" value={category.id} />
                <div>
                  <label htmlFor={`name-${category.id}`} className="field-label">Name</label>
                  <input id={`name-${category.id}`} name="name" defaultValue={category.name} required className="field !min-h-[38px]" />
                </div>
                <div>
                  <label htmlFor={`slug-${category.id}`} className="field-label">Slug</label>
                  <input id={`slug-${category.id}`} name="slug" defaultValue={category.slug} required className="field !min-h-[38px]" />
                </div>
                <div>
                  <label htmlFor={`sort-${category.id}`} className="field-label">Sort</label>
                  <input id={`sort-${category.id}`} name="sortOrder" type="number" defaultValue={category.sort_order} className="field !min-h-[38px]" />
                </div>
                <div>
                  <label htmlFor={`description-${category.id}`} className="field-label">Description</label>
                  <input id={`description-${category.id}`} name="description" defaultValue={category.description || ""} className="field !min-h-[38px]" />
                </div>
                <div className="flex items-end gap-2">
                  <label className="flex items-center gap-2 pb-2 text-[0.72rem] text-[#5c5548]">
                    <input type="checkbox" name="active" defaultChecked={category.active} className="h-4 w-4 accent-[#8b631f]" />
                    Active
                  </label>
                  <button type="submit" className="btn-outline-dark !min-h-[38px] !px-3 !text-[0.68rem]">
                    <Save size={13} /> Save
                  </button>
                </div>
              </form>

              {context.isSuperAdmin && (
                <form action={deleteCategoryAction} className="mt-2 border-t border-[#b98b43]/20 pt-2">
                  <input type="hidden" name="id" value={category.id} />
                  <ConfirmSubmitButton
                    confirmMessage={`Delete category "${category.name}"? Products will keep their history and become uncategorised.`}
                    className="inline-flex items-center gap-1 text-[0.68rem] font-semibold text-[#8b322b] hover:text-[#5f1f1a]"
                  >
                    <Trash2 size={12} /> Delete category
                  </ConfirmSubmitButton>
                  {(counts.get(category.id) ?? 0) > 0 && (
                    <span className="ml-2 text-[0.62rem] text-[#857b6a]">
                      Products keep their history and become uncategorised.
                    </span>
                  )}
                </form>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
