import { sendError } from '../../core/http/error.middleware.js';
import type { Response } from 'express';
import { Movie } from '../movies/models/movie.model.js';
import { Theatre } from '../movies/models/theatre.model.js';
import { Issue } from '../support/support.model.js';
import { User } from '../../models/user.model.js';
import { enrichMovies } from '../movies/movie.utils.js';
import type { AuthRequest } from '../../interfaces/auth.interface.js';
import { escapeRegex } from '../../utils/safeRegex.util.js';
import { isSupportStaff } from '../support/issueAccess.js';

export const unifiedSearch = async (req: AuthRequest, res: Response) => {
  try {
    const raw = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
    if (!raw) {
      return res.status(400).json({ success: false, message: 'Query parameter "q" is required' });
    }

    // "#some_tag" searches "some tag".
    const interpretedQ = raw.startsWith('#') ? raw.substring(1).replace(/_/g, ' ').trim() : raw;
    if (!interpretedQ) {
      return res.status(400).json({ success: false, message: 'Query parameter "q" is required' });
    }

    // Escaped: the text is matched literally ("c++", "Kantara (" never act as patterns).
    const escaped = escapeRegex(interpretedQ);
    const searchRegex = new RegExp(escaped, 'i');
    const exactRegex = new RegExp(`^${escaped}$`, 'i');

    // 1. SMART SIGNAL RESOLUTION (Exact Primary Match)
    const [primaryMovie, primaryTheatre, primaryUser] = await Promise.all([
      Movie.findOne({ title: exactRegex }),
      Theatre.findOne({ name: exactRegex }),
      User.findOne({ username: interpretedQ.toLowerCase() })
    ]);

    let primaryMatch: any = null;
    if (primaryUser) {
        primaryMatch = { type: 'user', data: primaryUser, redirectUrl: `/user/${primaryUser.username}` };
    } else if (primaryMovie) {
        primaryMatch = { type: 'movie', data: primaryMovie, redirectUrl: `/movie/${primaryMovie._id}` };
    } else if (primaryTheatre) {
        primaryMatch = { type: 'theatre', data: primaryTheatre, redirectUrl: `/theatre/${primaryTheatre._id}` };
    }

    // 2. BROAD SPECTRUM SEARCH
    const [movies, theatres, issues] = await Promise.all([
      Movie.find({
        $or: [
          { title: searchRegex },
          { genres: { $in: [searchRegex] } },
          { tags: { $in: [searchRegex] } }
        ]
      }).limit(5),
      Theatre.find({
        $or: [
          { name: searchRegex },
          { city: searchRegex },
          { tags: { $in: [searchRegex] } }
        ]
      }).limit(5),
      // Support tickets are private: only the caller's own (support staff see all;
      // anonymous visitors none). Searching everyone's tickets leaked their content.
      !req.user
        ? Promise.resolve([])
        : Issue.find({
            ...(isSupportStaff(req) ? {} : { userId: req.user.id }),
            $or: [
              { title: searchRegex },
              { description: searchRegex },
              { category: searchRegex }
            ]
          }).limit(5).populate('userId', 'name avatar')
    ]);

    const enrichedMovies = await enrichMovies(movies, req.user?.id);

    res.status(200).json({
      success: true,
      primaryMatch,
      results: {
        movies: enrichedMovies,
        theatres,
        issues: (issues as any[]).map(iss => ({
          ...iss.toObject(),
          type: 'support_ticket'
        }))
      }
    });
  } catch (error: unknown) {
    sendError(res, error, req);
  }
};
