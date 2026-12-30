import type { User } from 'firebase/auth';
import { saveProfile } from './profile';
import { supabase } from './supabase';

export interface CourseStats {
  courseId: string;
  count: number;
  average: number | null;
}

// Stats for every published course, keyed by course slug (one small query per page).
export async function getCourseStats(): Promise<Map<string, CourseStats>> {
  const { data, error } = await supabase
    .from('course_rating_stats')
    .select('course_id, slug, rating_count, average_rating');
  if (error) throw error;

  return new Map(
    data.map((row) => [
      row.slug,
      {
        courseId: row.course_id,
        count: row.rating_count,
        average: row.average_rating == null ? null : Number(row.average_rating),
      },
    ]),
  );
}

// The reader's own rating for a course, or null if they haven't rated it.
export async function getMyRating(user: User, courseId: string): Promise<number | null> {
  const { data, error } = await supabase
    .from('ratings')
    .select('rating')
    .eq('user_id', user.uid)
    .eq('course_id', courseId)
    .is('module_id', null)
    .maybeSingle();
  if (error) throw error;
  return data?.rating ?? null;
}

// Adds or changes the reader's rating for a whole course.
export async function rateCourse(user: User, courseId: string, rating: number) {
  // ratings.user_id references users, so make sure the profile row exists first.
  await saveProfile(user);

  const { error } = await supabase
    .from('ratings')
    .upsert(
      { user_id: user.uid, course_id: courseId, module_id: null, rating },
      { onConflict: 'user_id,course_id,module_id' },
    );
  if (error) throw error;
}
