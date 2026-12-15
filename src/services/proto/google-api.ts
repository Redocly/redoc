// Converted with protobuf.js from google/api/{field_behavior,resource,client,launch_stage}.proto
// of googleapis/googleapis at 0b8cd308f11dda6e1adb1a6df69e82e3227dc361.
// Copyright 2026 Google LLC. Licensed under the Apache License, Version 2.0:
// http://www.apache.org/licenses/LICENSE-2.0

export const fieldBehaviorJson = {
  nested: {
    google: {
      nested: {
        api: {
          nested: {
            field_behavior: {
              rule: 'repeated',
              type: 'google.api.FieldBehavior',
              id: 1052,
              extend: 'google.protobuf.FieldOptions',
            },
            FieldBehavior: {
              values: {
                FIELD_BEHAVIOR_UNSPECIFIED: 0,
                OPTIONAL: 1,
                REQUIRED: 2,
                OUTPUT_ONLY: 3,
                INPUT_ONLY: 4,
                IMMUTABLE: 5,
                UNORDERED_LIST: 6,
                NON_EMPTY_DEFAULT: 7,
                IDENTIFIER: 8,
              },
            },
          },
        },
      },
    },
  },
};

export const resourceJson = {
  nested: {
    google: {
      nested: {
        api: {
          nested: {
            resource_reference: {
              type: 'google.api.ResourceReference',
              id: 1055,
              extend: 'google.protobuf.FieldOptions',
            },
            resource_definition: {
              rule: 'repeated',
              type: 'google.api.ResourceDescriptor',
              id: 1053,
              extend: 'google.protobuf.FileOptions',
            },
            resource: {
              type: 'google.api.ResourceDescriptor',
              id: 1053,
              extend: 'google.protobuf.MessageOptions',
            },
            ResourceDescriptor: {
              fields: {
                type: { type: 'string', id: 1 },
                pattern: { rule: 'repeated', type: 'string', id: 2 },
                name_field: { type: 'string', id: 3 },
                history: { type: 'History', id: 4 },
                plural: { type: 'string', id: 5 },
                singular: { type: 'string', id: 6 },
                style: { rule: 'repeated', type: 'Style', id: 10 },
              },
              nested: {
                History: {
                  values: {
                    HISTORY_UNSPECIFIED: 0,
                    ORIGINALLY_SINGLE_PATTERN: 1,
                    FUTURE_MULTI_PATTERN: 2,
                  },
                },
                Style: { values: { STYLE_UNSPECIFIED: 0, DECLARATIVE_FRIENDLY: 1 } },
              },
            },
            ResourceReference: {
              fields: { type: { type: 'string', id: 1 }, child_type: { type: 'string', id: 2 } },
            },
          },
        },
      },
    },
  },
};

export const clientJson = {
  nested: {
    google: {
      nested: {
        api: {
          nested: {
            method_signature: {
              rule: 'repeated',
              type: 'string',
              id: 1051,
              extend: 'google.protobuf.MethodOptions',
            },
            default_host: { type: 'string', id: 1049, extend: 'google.protobuf.ServiceOptions' },
            oauth_scopes: { type: 'string', id: 1050, extend: 'google.protobuf.ServiceOptions' },
            api_version: {
              type: 'string',
              id: 525000001,
              extend: 'google.protobuf.ServiceOptions',
            },
            CommonLanguageSettings: {
              fields: {
                reference_docs_uri: { type: 'string', id: 1, options: { deprecated: true } },
                destinations: { rule: 'repeated', type: 'ClientLibraryDestination', id: 2 },
                selective_gapic_generation: { type: 'SelectiveGapicGeneration', id: 3 },
              },
            },
            ClientLibrarySettings: {
              fields: {
                version: { type: 'string', id: 1 },
                launch_stage: { type: 'LaunchStage', id: 2 },
                rest_numeric_enums: { type: 'bool', id: 3 },
                java_settings: { type: 'JavaSettings', id: 21 },
                cpp_settings: { type: 'CppSettings', id: 22 },
                php_settings: { type: 'PhpSettings', id: 23 },
                python_settings: { type: 'PythonSettings', id: 24 },
                node_settings: { type: 'NodeSettings', id: 25 },
                dotnet_settings: { type: 'DotnetSettings', id: 26 },
                ruby_settings: { type: 'RubySettings', id: 27 },
                go_settings: { type: 'GoSettings', id: 28 },
              },
            },
            Publishing: {
              fields: {
                method_settings: { rule: 'repeated', type: 'MethodSettings', id: 2 },
                new_issue_uri: { type: 'string', id: 101 },
                documentation_uri: { type: 'string', id: 102 },
                api_short_name: { type: 'string', id: 103 },
                github_label: { type: 'string', id: 104 },
                codeowner_github_teams: { rule: 'repeated', type: 'string', id: 105 },
                doc_tag_prefix: { type: 'string', id: 106 },
                organization: { type: 'ClientLibraryOrganization', id: 107 },
                library_settings: { rule: 'repeated', type: 'ClientLibrarySettings', id: 109 },
                proto_reference_documentation_uri: { type: 'string', id: 110 },
                rest_reference_documentation_uri: { type: 'string', id: 111 },
              },
            },
            JavaSettings: {
              fields: {
                library_package: { type: 'string', id: 1 },
                service_class_names: { keyType: 'string', type: 'string', id: 2 },
                common: { type: 'CommonLanguageSettings', id: 3 },
              },
            },
            CppSettings: { fields: { common: { type: 'CommonLanguageSettings', id: 1 } } },
            PhpSettings: {
              fields: {
                common: { type: 'CommonLanguageSettings', id: 1 },
                library_package: { type: 'string', id: 2 },
              },
            },
            PythonSettings: {
              fields: {
                common: { type: 'CommonLanguageSettings', id: 1 },
                experimental_features: { type: 'ExperimentalFeatures', id: 2 },
              },
              nested: {
                ExperimentalFeatures: {
                  fields: {
                    rest_async_io_enabled: { type: 'bool', id: 1 },
                    protobuf_pythonic_types_enabled: { type: 'bool', id: 2 },
                    unversioned_package_disabled: { type: 'bool', id: 3 },
                  },
                },
              },
            },
            NodeSettings: { fields: { common: { type: 'CommonLanguageSettings', id: 1 } } },
            DotnetSettings: {
              fields: {
                common: { type: 'CommonLanguageSettings', id: 1 },
                renamed_services: { keyType: 'string', type: 'string', id: 2 },
                renamed_resources: { keyType: 'string', type: 'string', id: 3 },
                ignored_resources: { rule: 'repeated', type: 'string', id: 4 },
                forced_namespace_aliases: { rule: 'repeated', type: 'string', id: 5 },
                handwritten_signatures: { rule: 'repeated', type: 'string', id: 6 },
              },
            },
            RubySettings: { fields: { common: { type: 'CommonLanguageSettings', id: 1 } } },
            GoSettings: {
              fields: {
                common: { type: 'CommonLanguageSettings', id: 1 },
                renamed_services: { keyType: 'string', type: 'string', id: 2 },
              },
            },
            MethodSettings: {
              fields: {
                selector: { type: 'string', id: 1 },
                long_running: { type: 'LongRunning', id: 2 },
                auto_populated_fields: { rule: 'repeated', type: 'string', id: 3 },
                batching: { type: 'BatchingConfigProto', id: 4 },
              },
              nested: {
                LongRunning: {
                  fields: {
                    initial_poll_delay: { type: 'google.protobuf.Duration', id: 1 },
                    poll_delay_multiplier: { type: 'float', id: 2 },
                    max_poll_delay: { type: 'google.protobuf.Duration', id: 3 },
                    total_poll_timeout: { type: 'google.protobuf.Duration', id: 4 },
                  },
                },
              },
            },
            ClientLibraryOrganization: {
              values: {
                CLIENT_LIBRARY_ORGANIZATION_UNSPECIFIED: 0,
                CLOUD: 1,
                ADS: 2,
                PHOTOS: 3,
                STREET_VIEW: 4,
                SHOPPING: 5,
                GEO: 6,
                GENERATIVE_AI: 7,
              },
            },
            ClientLibraryDestination: {
              values: {
                CLIENT_LIBRARY_DESTINATION_UNSPECIFIED: 0,
                GITHUB: 10,
                PACKAGE_MANAGER: 20,
              },
            },
            SelectiveGapicGeneration: {
              fields: {
                methods: { rule: 'repeated', type: 'string', id: 1 },
                generate_omitted_as_internal: { type: 'bool', id: 2 },
              },
            },
            BatchingConfigProto: {
              fields: {
                thresholds: { type: 'BatchingSettingsProto', id: 1 },
                batch_descriptor: { type: 'BatchingDescriptorProto', id: 2 },
              },
            },
            BatchingSettingsProto: {
              fields: {
                element_count_threshold: { type: 'int32', id: 1 },
                request_byte_threshold: { type: 'int64', id: 2 },
                delay_threshold: { type: 'google.protobuf.Duration', id: 3 },
                element_count_limit: { type: 'int32', id: 4 },
                request_byte_limit: { type: 'int32', id: 5 },
                flow_control_element_limit: { type: 'int32', id: 6 },
                flow_control_byte_limit: { type: 'int32', id: 7 },
                flow_control_limit_exceeded_behavior: {
                  type: 'FlowControlLimitExceededBehaviorProto',
                  id: 8,
                },
              },
            },
            FlowControlLimitExceededBehaviorProto: {
              values: { UNSET_BEHAVIOR: 0, THROW_EXCEPTION: 1, BLOCK: 2, IGNORE: 3 },
            },
            BatchingDescriptorProto: {
              fields: {
                batched_field: { type: 'string', id: 1 },
                discriminator_fields: { rule: 'repeated', type: 'string', id: 2 },
                subresponse_field: { type: 'string', id: 3 },
              },
            },
          },
        },
      },
    },
  },
};

export const launchStageJson = {
  nested: {
    google: {
      nested: {
        api: {
          nested: {
            LaunchStage: {
              values: {
                LAUNCH_STAGE_UNSPECIFIED: 0,
                UNIMPLEMENTED: 6,
                PRELAUNCH: 7,
                EARLY_ACCESS: 1,
                ALPHA: 2,
                BETA: 3,
                GA: 4,
                DEPRECATED: 5,
              },
            },
          },
        },
      },
    },
  },
};
