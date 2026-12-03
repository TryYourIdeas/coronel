## docs/design
A directory with the different design solutions and decisions for the application 
It has an architecture subdirectory containing the different architecture documents for the project
- The subdirectory architecture/current has the current project architecture
- The subdirectory architecture/next contains the architecture changes
In each of the architecture subdirectory will be 4 documents following the TOGAF architecture domains:
- business-architecture.md with the business drivers, actors, capability map, value streams, business services and governance
- data-architecture.md with the logical and physical data model, data lifecycle, integrity rules and distribution across consumers
- application-architecture.md with the application components, their interfaces, the capability realization map and key design decisions
- technology-architecture.md with the runtime platform, technology stack, process topology, environment configuration and operational constraints
architecture/current has the 4 documents describing the system as built; architecture/next has the 4 documents describing the planned changes, each written as a delta keyed to business changes B1-B6.

It has an apis subdirectory with the openapi documentation of all apis.


## docs/user-manuals
A directory with the documentation a user can reference to in order to use the application
It has 4 files:
- config.md with the configuration instructions (environment variales for example and configuration steps)    
- manual.md which show steps by steps intructions on how to use the different features to accomplish different goals
- features.md which list each of the features the system have and their capabilities.
- troubleshooting.md which list common problems the user can find and it's solution or workaround.

## docs/features   
A directory with subdirectory for each product feature.
Each subdirectory name must be a 30 chars reference to the feature name with the creation date in the format yyyymmdd as part of the name: ex: show-projects-20261202
Each subdirectory must have:
- a spec.md file with the specification of the feature
- a design.md file with the technical design of the feature
- a plan.md file with the implementation plan of the feature.

