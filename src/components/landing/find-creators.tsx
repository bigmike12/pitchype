import { HeroOrbit } from "./hero-orbit";
import { HeroSearch } from "./hero-search";

/** The creator search on its ring of sample creators and businesses. */
export function FindCreators() {
  return (
    <section
      id="find-creators"
      aria-labelledby="find-creators-title"
      className="container-page section-y"
    >
      <h2
        id="find-creators-title"
        className="mx-auto max-w-[20ch] text-center text-display-lg"
      >
        Find creators by niche, place and platform
      </h2>
      <div className="mt-10 sm:mt-14">
        <HeroOrbit>
          <HeroSearch />
        </HeroOrbit>
      </div>
    </section>
  );
}
