import { useEffect, useRef, useState } from "react";
import { Quote, Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ScrollReveal } from "./ScrollReveal";
import { SectionIntro } from "./HomeChrome";

interface Testimonial {
  id: string;
  rating: number;
  message: string;
  created_at: string;
  user_id: string | null;
  student_name: string | null;
}

interface FeedbackRow {
  id: string;
  rating: number;
  message: string;
  created_at: string;
  user_id: string | null;
}

interface ProfileRow {
  id: string;
  full_name: string | null;
}

/** Minimal typed surface of the existing read-only approved-feedback query. */
interface FeedbackReadClient {
  from(table: "feedback"): {
    select(columns: string): {
      eq(
        column: string,
        value: unknown,
      ): {
        order(
          column: string,
          options: { ascending: boolean },
        ): {
          limit(count: number): PromiseLike<{ data: FeedbackRow[] | null; error: unknown }>;
        };
      };
    };
  };
  from(table: "profiles"): {
    select(columns: string): {
      in(column: string, values: string[]): PromiseLike<{ data: ProfileRow[] | null }>;
    };
  };
}

/**
 * Approved student feedback from the existing `feedback` table.
 * Query, approval filter and limit are preserved from the original homepage.
 */
export function HomeTestimonials() {
  const [testimonials, setTestimonials] = useState<Testimonial[]>([]);
  const fetchedRef = useRef(false);

  useEffect(() => {
    if (fetchedRef.current) return;
    fetchedRef.current = true;

    (async () => {
      try {
        const db = supabase as unknown as FeedbackReadClient;
        const { data, error } = await db
          .from("feedback")
          .select("id, rating, message, created_at, user_id")
          .eq("status", "approved")
          .order("created_at", { ascending: false })
          .limit(6);
        if (error || !data || data.length === 0) return;

        const userIds = [...new Set(data.map((item) => item.user_id).filter(Boolean) as string[])];

        const profileMap: Record<string, string | null> = {};
        if (userIds.length > 0) {
          const { data: profiles } = await db
            .from("profiles")
            .select("id, full_name")
            .in("id", userIds);
          if (profiles) {
            for (const profile of profiles) {
              profileMap[profile.id] = profile.full_name;
            }
          }
        }

        setTestimonials(
          data.map((item) => ({
            ...item,
            student_name: item.user_id ? (profileMap[item.user_id] ?? null) : null,
          })),
        );
      } catch {
        // Testimonials are non-critical and optional on the homepage.
      }
    })();
  }, []);

  if (testimonials.length === 0) return null;

  return (
    <section id="testimonials" className="yr-section yr-section--surface">
      <div className="mx-auto w-full max-w-7xl px-5 sm:px-6 lg:px-8">
        <ScrollReveal>
          <SectionIntro
            eyebrow="Testimonials"
            title="Student experiences"
            description="Feedback submitted through the platform and approved for public display."
          />
        </ScrollReveal>

        <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {testimonials.map((testimonial, index) => (
            <ScrollReveal key={testimonial.id} delay={index * 70} className="h-full">
              <figure className="yr-testimonial-card flex h-full flex-col">
                <Quote aria-hidden="true" className="h-7 w-7 text-yr-accent/25" />
                <blockquote className="mt-3 flex-1 text-[15px] leading-relaxed text-yr-text">
                  {testimonial.message}
                </blockquote>
                <div
                  className="mt-5 flex items-center gap-0.5"
                  aria-label={`Rated ${testimonial.rating} out of 5`}
                >
                  {[0, 1, 2, 3, 4].map((starIndex) => (
                    <Star
                      key={starIndex}
                      aria-hidden="true"
                      className={
                        starIndex < testimonial.rating
                          ? "h-3.5 w-3.5 fill-yr-accent text-yr-accent"
                          : "h-3.5 w-3.5 text-yr-border"
                      }
                    />
                  ))}
                </div>
                <figcaption className="mt-4 flex items-center gap-3 border-t border-yr-border pt-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-yr-accent to-yr-accent-3 text-sm font-bold text-white">
                    {testimonial.student_name
                      ? testimonial.student_name.charAt(0).toUpperCase()
                      : "S"}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium text-yr-text">
                      {testimonial.student_name ?? "Student"}
                    </span>
                    <span className="block text-[13px] text-yr-muted">
                      {new Date(testimonial.created_at).toLocaleDateString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                  </span>
                </figcaption>
              </figure>
            </ScrollReveal>
          ))}
        </div>
      </div>
    </section>
  );
}
