"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Loader2, Send, XCircle } from "lucide-react";
import { enquiryTypes } from "@/lib/site";
import {
  contactFormDefaults,
  contactFormSchema,
  type ContactFormInput,
} from "@/lib/validation/contact";

export function ContactForm({
  defaultEnquiryType = "product",
  defaultMessage = "",
}: {
  defaultEnquiryType?: ContactFormInput["enquiryType"];
  defaultMessage?: string;
} = {}) {
  const [submissionState, setSubmissionState] = useState<{
    type: "idle" | "success" | "error";
    message: string;
  }>({ type: "idle", message: "" });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ContactFormInput>({
    resolver: zodResolver(contactFormSchema),
    defaultValues: {
      ...contactFormDefaults,
      enquiryType: defaultEnquiryType,
      message: defaultMessage,
    },
  });

  async function onSubmit(values: ContactFormInput) {
    setSubmissionState({ type: "idle", message: "" });
    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const data = (await response.json()) as { message?: string; reference?: string };
      if (!response.ok) {
        setSubmissionState({
          type: "error",
          message: data.message || "We could not send your message. Please try again.",
        });
        return;
      }
      setSubmissionState({
        type: "success",
        message: data.reference
          ? `Thank you. Your enquiry has been received. Reference: ${data.reference}`
          : "Thank you. Your enquiry has been received.",
      });
      reset({
        ...contactFormDefaults,
        enquiryType: defaultEnquiryType,
        message: defaultMessage,
      });
    } catch {
      setSubmissionState({
        type: "error",
        message: "Network error. Please check your connection and try again.",
      });
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      {submissionState.type !== "idle" && (
        <div
          role={submissionState.type === "error" ? "alert" : "status"}
          className={`flex items-start gap-2.5 rounded-lg border p-3.5 text-sm leading-6 ${
            submissionState.type === "success"
              ? "border-[#2f6b4f]/25 bg-[#2f6b4f]/8 text-[#285b43]"
              : "border-[#a33a32]/25 bg-[#a33a32]/7 text-[#8f322b]"
          }`}
        >
          {submissionState.type === "success" ? (
            <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
          ) : (
            <XCircle size={18} className="mt-0.5 shrink-0" />
          )}
          {submissionState.message}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="contact-name" className="field-label">
            Full name <span aria-hidden="true">*</span>
          </label>
          <input
            id="contact-name"
            autoComplete="name"
            className="field"
            aria-invalid={Boolean(errors.fullName)}
            aria-describedby={errors.fullName ? "contact-name-error" : undefined}
            {...register("fullName")}
          />
          {errors.fullName && (
            <p id="contact-name-error" className="field-error">
              {errors.fullName.message}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="contact-email" className="field-label">
            Email <span aria-hidden="true">*</span>
          </label>
          <input
            id="contact-email"
            type="email"
            autoComplete="email"
            inputMode="email"
            className="field"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "contact-email-error" : undefined}
            {...register("email")}
          />
          {errors.email && (
            <p id="contact-email-error" className="field-error">
              {errors.email.message}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="contact-phone" className="field-label">
            Phone number <span aria-hidden="true">*</span>
          </label>
          <input
            id="contact-phone"
            type="tel"
            autoComplete="tel-national"
            inputMode="tel"
            placeholder="+91"
            className="field"
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={errors.phone ? "contact-phone-error" : undefined}
            {...register("phone")}
          />
          {errors.phone && (
            <p id="contact-phone-error" className="field-error">
              {errors.phone.message}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="contact-type" className="field-label">
            Enquiry type <span aria-hidden="true">*</span>
          </label>
          <select
            id="contact-type"
            className="field"
            aria-invalid={Boolean(errors.enquiryType)}
            {...register("enquiryType")}
          >
            {enquiryTypes.map((type) => (
              <option key={type.value} value={type.value}>
                {type.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="contact-message" className="field-label">
          Your message <span aria-hidden="true">*</span>
        </label>
        <textarea
          id="contact-message"
          rows={5}
          className="field resize-y"
          placeholder="Tell us how we can help…"
          aria-invalid={Boolean(errors.message)}
          aria-describedby={errors.message ? "contact-message-error" : "contact-message-hint"}
          {...register("message")}
        />
        <div className="mt-1 flex justify-between gap-3">
          {errors.message ? (
            <p id="contact-message-error" className="field-error">
              {errors.message.message}
            </p>
          ) : (
            <p id="contact-message-hint" className="text-[0.68rem] text-[#7d7260]">
              Please avoid sharing payment credentials or sensitive information.
            </p>
          )}
        </div>
      </div>

      <div className="hidden" aria-hidden="true">
        <label htmlFor="contact-website">Website</label>
        <input id="contact-website" tabIndex={-1} autoComplete="off" {...register("website")} />
      </div>

      <label className="flex cursor-pointer items-start gap-2.5 text-[0.72rem] leading-5 text-[#5c5548]">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 shrink-0 accent-[#8b631f]"
          aria-invalid={Boolean(errors.consent)}
          {...register("consent")}
        />
        <span>
          I agree to the{" "}
          <a href="/policies/privacy" className="link-gold" target="_blank" rel="noreferrer">
            privacy policy
          </a>{" "}
          and consent to Vasudhaiva using my details to respond to this enquiry.
        </span>
      </label>
      {errors.consent && <p className="field-error">{errors.consent.message}</p>}

      <button type="submit" disabled={isSubmitting} className="btn-gold w-full sm:w-auto">
        {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
        {isSubmitting ? "Sending…" : "Send Message"}
      </button>
    </form>
  );
}
