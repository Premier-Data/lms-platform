import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccuracyItemForm } from "@/components/accuracy-item-form";

export default function NewAccuracyItemPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <Link
        href="/admin/accuracy"
        className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft size={18} />
        Back to Accuracy Builder
      </Link>
      <div className="rounded-2xl border border-slate-200 bg-white p-8">
        <h1 className="text-2xl font-bold text-slate-900">Create an accuracy item</h1>
        <p className="mt-2 text-sm text-slate-500">
          Start with the basics. You can upload the master JSON next.
        </p>
        <div className="mt-8">
          <AccuracyItemForm />
        </div>
      </div>
    </div>
  );
}
