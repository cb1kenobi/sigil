self.__BUILD_MANIFEST = {
  "__rewrites": {
    "afterFiles": [],
    "beforeFiles": [
      {
        "source": "/:root(docs|reference).md",
        "destination": "/md/:root"
      },
      {
        "source": "/:root(docs|reference)/:path*.md",
        "destination": "/md/:root/:path*"
      }
    ],
    "fallback": []
  },
  "sortedPages": [
    "/_app",
    "/_error"
  ]
};self.__BUILD_MANIFEST_CB && self.__BUILD_MANIFEST_CB()