import mongoose, { Schema } from 'mongoose';

/**
 * "I'm interested" in a movie: one row per (movie, user).
 *
 * Kept out of the movie document on purpose: an embedded array of user ids
 * grows without bound (and every movie list shipped it to every visitor).
 * The movie keeps only `interestedCount`, updated together with this row.
 */
export interface IMovieInterest {
  movieId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  createdAt: Date;
}

const MovieInterestSchema = new Schema<IMovieInterest>(
  {
    movieId: { type: Schema.Types.ObjectId, ref: 'Movie', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// One interest per user per movie; also serves "is this user interested in these movies".
MovieInterestSchema.index({ userId: 1, movieId: 1 }, { unique: true });
// "Who is interested in this movie", newest first.
MovieInterestSchema.index({ movieId: 1, createdAt: -1 });

export const MovieInterest = mongoose.model<IMovieInterest>('MovieInterest', MovieInterestSchema);
