import { Link } from "react-router-dom";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { API_BASE_URL } from "../config/env";
import { Star } from "lucide-react";

// Seeded random so each therapist gets consistent dummy ratings across renders
const seededRandom = (seed) => {
  let x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
};

const getDummyRating = (id) => {
  // Generate a hash from the id string
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash << 5) - hash + id.charCodeAt(i);
  const rating = 3.5 + seededRandom(hash) * 1.5; // Range: 3.5 – 5.0
  const reviews = Math.floor(5 + seededRandom(hash + 1) * 45); // Range: 5 – 50
  return { rating: Math.round(rating * 10) / 10, reviews };
};

function StarRating({ rating, reviews }) {
  const full = Math.floor(rating);
  const hasHalf = rating - full >= 0.3;
  const empty = 5 - full - (hasHalf ? 1 : 0);

  return (
    <div className="flex items-center gap-1.5 mt-2">
      <div className="flex items-center gap-0.5">
        {/* Full stars */}
        {Array.from({ length: full }).map((_, i) => (
          <Star key={`f${i}`} className="w-4 h-4 fill-amber-400 text-amber-400" />
        ))}
        {/* Half star */}
        {hasHalf && (
          <div className="relative w-4 h-4">
            <Star className="w-4 h-4 text-gray-300 absolute" />
            <div className="overflow-hidden w-[50%] absolute">
              <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
            </div>
          </div>
        )}
        {/* Empty stars */}
        {Array.from({ length: empty }).map((_, i) => (
          <Star key={`e${i}`} className="w-4 h-4 text-gray-300" />
        ))}
      </div>
      <span className="text-sm font-semibold text-gray-700">{rating}</span>
      <span className="text-xs text-gray-400">({reviews})</span>
    </div>
  );
}

function Therapists() {
  const [therapists, setTherapists] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchTherapists();
  }, []);

  const fetchTherapists = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/therapists`);
      if (!response.ok) throw new Error("Failed to fetch therapists");
      const data = await response.json();
      setTherapists(data);
    } catch (error) {
      console.error("Fetch error:", error);
      toast.error("Failed to load therapists");
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="p-4 sm:p-6 bg-gray-50 min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-mindease-300 border-t-mindease-600"></div>
          <p className="text-mindease-600 mt-2">Loading therapists...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 md:p-10 bg-gray-50 min-h-screen">
      <h1 className="text-3xl sm:text-4xl mb-6 font-bold gradient-title inline-block">Our Therapists</h1>

      {therapists.length === 0 ? (
        <div className="text-center py-12">
          <p className="text-mindease-600">No therapists available at the moment.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
          {therapists.map((t) => {
            // Use real data if available, otherwise fall back to deterministic dummy data
            const hasRealRating = t.averageRating > 0 || (t.ratings && t.ratings.length > 0);
            const ratingData = hasRealRating
              ? { rating: t.averageRating || 0, reviews: t.totalReviews || t.ratings?.length || 0 }
              : getDummyRating(t._id);

            return (
              <div
                key={t._id}
                className="bg-white rounded-lg shadow-lg overflow-hidden hover:shadow-2xl transition"
              >
                <img
                  src={t.profilePicture || "https://randomuser.me/api/portraits/lego/1.jpg"}
                  alt={t.name}
                  className="w-full h-56 object-cover"
                />
                <div className="p-4">
                  <h2 className="text-xl font-semibold">{t.name}</h2>
                  <p className="text-sm text-gray-600">
                    {t.specialization?.join(", ") || "General Therapy"}
                  </p>

                  {/* Star Rating */}
                  <StarRating rating={ratingData.rating} reviews={ratingData.reviews} />

                  {t.experience && (
                    <p className="text-sm mt-2 text-gray-700">
                      {t.experience} years experience
                    </p>
                  )}
                  {t.hourlyRate && (
                    <p className="text-sm text-mindease-600 mt-2">
                      ₹{t.hourlyRate} / session
                    </p>
                  )}
                  <Link
                    to={`/therapist/${t._id}`}
                    className="mt-4 inline-block bg-mindease-500 text-white px-4 py-2 rounded-lg hover:bg-mindease-600 transition"
                  >
                    View Details
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default Therapists;
