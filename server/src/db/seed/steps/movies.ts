import type { HydratedDocument } from 'mongoose';
import { Movie } from '../../../modules/movies/models/movie.model.js';
import { MovieInterest } from '../../../modules/movies/models/movieInterest.model.js';
import type { IMovie } from '../../../interfaces/models.interface.js';
import { MovieStatus } from '../../../constants/enums.js';
import { moviesData } from '../data/movies.data.js';
import { log, shuffle, randomInt, toTag } from '../helpers.js';
import type { UserDoc } from './users.js';

export type MovieDoc = HydratedDocument<IMovie>;

export const seedMovies = async (users: UserDoc[]): Promise<MovieDoc[]> => {
  log('🎬', `Seeding ${moviesData.length} movies...`);

  // Pick interested users per movie first, so each movie's count matches its interest rows.
  const interestedBy = moviesData.map((m) =>
    m.showStatus === MovieStatus.UPCOMING || Math.random() > 0.5
      ? shuffle(users).slice(0, randomInt(1, 3)).map((u) => u._id)
      : [],
  );

  const created = await Movie.insertMany(moviesData.map((m, i) => ({
    ...m,
    interestedCount: interestedBy[i]!.length,
    tags: [...m.genres.map(toTag), toTag(m.certification), toTag(m.language), toTag(m.title)],
  })));

  await MovieInterest.insertMany(
    created.flatMap((movie, i) => interestedBy[i]!.map((userId) => ({ movieId: movie._id, userId }))),
    { ordered: false },
  );

  log('✅', `${created.length} movies seeded`);
  return created as MovieDoc[];
};
