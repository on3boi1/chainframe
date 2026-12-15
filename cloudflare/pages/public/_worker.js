// Forward the original request through a private service binding.
// Both public addresses share one investigation engine, budget and archive.
export default {
  fetch(request, env) {
    return env.CHAINFRAME.fetch(request);
  }
};
