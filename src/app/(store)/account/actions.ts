"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAuthClient } from "@/lib/supabase/auth";
import { addressSchema, profileSchema } from "@/lib/validation/account";

async function requireUser() {
  const supabase = await createAuthClient();
  if (!supabase) throw new Error("NOT_CONFIGURED");
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/account");
  return { supabase, user };
}

function bool(value: FormDataEntryValue | null) {
  return value === "on" || value === "true" || value === "1";
}

export async function updateProfileAction(formData: FormData) {
  const { supabase, user } = await requireUser();
  const parsed = profileSchema.safeParse({
    fullName: formData.get("fullName"),
    phone: formData.get("phone") ?? "",
  });
  if (!parsed.success) {
    redirect(`/account/profile?error=${encodeURIComponent(parsed.error.issues[0]?.message || "Check the form.")}`);
  }

  const { error } = await supabase
    .from("profiles")
    .update({ full_name: parsed.data.fullName, phone: parsed.data.phone || null })
    .eq("id", user.id);

  if (error) {
    redirect("/account/profile?error=Could+not+save+your+profile.");
  }

  await supabase.auth.updateUser({
    data: { full_name: parsed.data.fullName, phone: parsed.data.phone || null },
  });

  revalidatePath("/account");
  revalidatePath("/account/profile");
  redirect("/account/profile?saved=1");
}

export async function saveAddressAction(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = String(formData.get("id") || "");
  const parsed = addressSchema.safeParse({
    label: formData.get("label") ?? "",
    recipientName: formData.get("recipientName"),
    phone: formData.get("phone"),
    line1: formData.get("line1"),
    line2: formData.get("line2") ?? "",
    landmark: formData.get("landmark") ?? "",
    city: formData.get("city"),
    state: formData.get("state"),
    postalCode: formData.get("postalCode"),
    isDefault: bool(formData.get("isDefault")),
  });

  if (!parsed.success) {
    redirect(
      `/account/addresses?error=${encodeURIComponent(parsed.error.issues[0]?.message || "Check the address.")}`,
    );
  }

  const payload = {
    label: parsed.data.label || null,
    recipient_name: parsed.data.recipientName,
    phone: parsed.data.phone,
    line1: parsed.data.line1,
    line2: parsed.data.line2 || null,
    landmark: parsed.data.landmark || null,
    city: parsed.data.city,
    state: parsed.data.state,
    postal_code: parsed.data.postalCode,
    country: "India" as const,
  };

  if (id) {
    const { error } = await supabase
      .from("addresses")
      .update(payload)
      .eq("id", id)
      .eq("user_id", user.id);
    if (error) redirect("/account/addresses?error=Could+not+save+that+address.");

    if (parsed.data.isDefault) {
      const { error: defaultError } = await supabase.rpc("set_default_address", {
        p_address_id: id,
      });
      if (defaultError) redirect("/account/addresses?error=Could+not+set+default+address.");
    }
  } else {
    const { count } = await supabase
      .from("addresses")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id);
    const shouldBeDefault = parsed.data.isDefault || (count ?? 0) === 0;
    const { data: inserted, error } = await supabase
      .from("addresses")
      .insert({
        ...payload,
        user_id: user.id,
        is_default: false,
      })
      .select("id")
      .single();
    if (error || !inserted) redirect("/account/addresses?error=Could+not+save+that+address.");

    if (shouldBeDefault) {
      const { error: defaultError } = await supabase.rpc("set_default_address", {
        p_address_id: inserted.id,
      });
      if (defaultError) redirect("/account/addresses?error=Could+not+set+default+address.");
    }
  }

  revalidatePath("/account/addresses");
  redirect("/account/addresses?saved=1");
}

export async function deleteAddressAction(formData: FormData) {
  const { supabase, user } = await requireUser();
  const id = String(formData.get("id") || "");
  if (!id) redirect("/account/addresses");
  const { error } = await supabase
    .from("addresses")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);
  if (error) redirect("/account/addresses?error=Could+not+remove+that+address.");
  revalidatePath("/account/addresses");
  redirect("/account/addresses?deleted=1");
}

export async function setDefaultAddressAction(formData: FormData) {
  const { supabase } = await requireUser();
  const id = String(formData.get("id") || "");
  if (!id) redirect("/account/addresses");
  const { error } = await supabase.rpc("set_default_address", { p_address_id: id });
  if (error) redirect("/account/addresses?error=Could+not+set+default+address.");
  revalidatePath("/account/addresses");
  redirect("/account/addresses?saved=1");
}

export async function requestAccountDeletionAction(formData: FormData) {
  const { supabase, user } = await requireUser();
  const reason = String(formData.get("reason") || "").slice(0, 1000);
  await supabase.from("user_deletion_requests").insert({
    user_id: user.id,
    reason: reason || null,
    status: "requested",
  });
  await supabase
    .from("profiles")
    .update({ deletion_requested_at: new Date().toISOString() })
    .eq("id", user.id);
  revalidatePath("/account/profile");
  redirect("/account/profile?deletion=requested");
}
