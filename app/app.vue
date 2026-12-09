<template>
  <div>
    <header class="topbar">
      <NuxtLink to="/" class="brand">Coronel Planner</NuxtLink>
      <nav class="nav">
        <NuxtLink to="/" class="nav-link">Products</NuxtLink>
        <NuxtLink to="/tree" class="nav-link">Tree</NuxtLink>
        <NuxtLink to="/sprints" class="nav-link">Sprints</NuxtLink>
        <NuxtLink to="/projects" class="nav-link">Projects</NuxtLink>
        <NuxtLink to="/agents" class="nav-link">Agents</NuxtLink>
        <NuxtLink to="/traces" class="nav-link">Traces</NuxtLink>
      </nav>
    </header>
    <main class="container">
      <NuxtPage />
    </main>
    <ClientOnly>
      <AiChatPanel />
    </ClientOnly>
  </div>
</template>
